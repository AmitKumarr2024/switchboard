import { ObjectId, type Db, type Filter } from 'mongodb';
import { COLLECTIONS } from '../../shared/database/collections.js';
import { isDuplicateKeyError } from '../../shared/database/mongo-errors.js';
import type {
  IdempotencyDocument,
  IdempotencyRecord,
  PigeonSendRequest,
  StoredIdempotencyRecord,
} from './idempotency.types.js';

function toRecord(document: IdempotencyDocument): IdempotencyRecord {
  return {
    id: document._id,
    workspaceId: document.workspaceId,
    provider: document.provider,
    operation: document.operation,
    key: document.key,
    request: document.request,
    state: document.state,
    attempts: document.attempts,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    ...(document.leaseUntil ? { leaseUntil: document.leaseUntil } : {}),
    ...(document.nextAttemptAt ? { nextAttemptAt: document.nextAttemptAt } : {}),
    ...(document.providerMessageId ? { providerMessageId: document.providerMessageId } : {}),
  };
}

export class IdempotencyRepository {
  constructor(private readonly database: Db) {}

  async createOrGet(input: {
    workspaceId: string;
    key: string;
    request: PigeonSendRequest;
    now?: Date;
  }): Promise<StoredIdempotencyRecord> {
    const now = input.now ?? new Date();
    const filter = {
      workspaceId: input.workspaceId,
      provider: 'pigeon' as const,
      operation: 'message.send' as const,
      key: input.key,
    };
    const document: IdempotencyDocument = {
      _id: new ObjectId(),
      ...filter,
      request: input.request,
      state: 'queued',
      attempts: 0,
      createdAt: now,
      updatedAt: now,
    };

    try {
      const result = await this.collection().updateOne(
        filter,
        { $setOnInsert: document },
        { upsert: true },
      );
      const record = await this.collection().findOne(filter);
      if (!record) throw new Error('Outbound idempotency record was not persisted.');
      return { record: toRecord(record), created: result.upsertedCount === 1 };
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const existing = await this.collection().findOne({
        workspaceId: input.workspaceId,
        provider: 'pigeon',
        operation: 'message.send',
        $or: [{ key: input.key }, { 'request.client_ref': input.request.client_ref }],
      });
      if (!existing) throw error;
      return { record: toRecord(existing), created: false };
    }
  }

  async findByKey(workspaceId: string, key: string): Promise<IdempotencyRecord | null> {
    const record = await this.collection().findOne({
      workspaceId,
      provider: 'pigeon',
      operation: 'message.send',
      key,
    });
    return record ? toRecord(record) : null;
  }

  async claimForSending(
    workspaceId: string,
    key: string,
    now = new Date(),
    leaseMilliseconds = 30_000,
  ): Promise<IdempotencyRecord | null> {
    if (!Number.isInteger(leaseMilliseconds) || leaseMilliseconds < 1) {
      throw new RangeError('Outbound operation lease must be a positive integer.');
    }

    const filter: Filter<IdempotencyDocument> = {
      workspaceId,
      provider: 'pigeon',
      operation: 'message.send',
      key,
      $and: [
        {
          $or: [
            { state: 'queued' },
            { state: 'failed' },
            { state: 'processing', leaseUntil: { $lte: now } },
          ],
        },
        {
          $or: [
            { nextAttemptAt: { $exists: false } },
            { nextAttemptAt: { $lte: now } },
          ],
        },
      ],
    };
    const claimed = await this.collection().findOneAndUpdate(
      filter,
      {
        $set: {
          state: 'processing',
          leaseUntil: new Date(now.getTime() + leaseMilliseconds),
          updatedAt: now,
        },
        $unset: { nextAttemptAt: '' },
        $inc: { attempts: 1 },
      },
      { returnDocument: 'after' },
    );
    return claimed ? toRecord(claimed) : null;
  }

  async listReady(now = new Date(), limit = 50): Promise<IdempotencyRecord[]> {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new RangeError('Outbound operation batch size must be a positive integer.');
    }

    const records = await this.collection()
      .find({
        provider: 'pigeon',
        operation: 'message.send',
        $and: [
          {
            $or: [
              { state: 'queued' },
              { state: 'failed' },
              { state: 'processing', leaseUntil: { $lte: now } },
            ],
          },
          {
            $or: [
              { nextAttemptAt: { $exists: false } },
              { nextAttemptAt: { $lte: now } },
            ],
          },
        ],
      })
      .sort({ createdAt: 1, _id: 1 })
      .limit(Math.min(limit, 200))
      .toArray();
    return records.map(toRecord);
  }

  async markAccepted(
    workspaceId: string,
    key: string,
    providerMessageId: string,
    now = new Date(),
  ): Promise<boolean> {
    const result = await this.collection().updateOne(
      {
        workspaceId,
        provider: 'pigeon',
        operation: 'message.send',
        key,
        state: { $in: ['processing', 'queued', 'failed', 'accepted'] },
      },
      {
        $set: {
          state: 'accepted',
          providerMessageId,
          updatedAt: now,
        },
        $unset: { leaseUntil: '', nextAttemptAt: '' },
      },
    );
    return result.matchedCount === 1;
  }

  async markFailed(
    workspaceId: string,
    key: string,
    nextAttemptAt: Date,
    now = new Date(),
  ): Promise<boolean> {
    const result = await this.collection().updateOne(
      {
        workspaceId,
        provider: 'pigeon',
        operation: 'message.send',
        key,
        state: 'processing',
      },
      {
        $set: { state: 'failed', nextAttemptAt, updatedAt: now },
        $unset: { leaseUntil: '' },
      },
    );
    return result.matchedCount === 1;
  }

  async markRejected(
    workspaceId: string,
    key: string,
    now = new Date(),
  ): Promise<boolean> {
    const result = await this.collection().updateOne(
      { workspaceId, provider: 'pigeon', operation: 'message.send', key, state: 'processing' },
      {
        $set: { state: 'rejected', updatedAt: now },
        $unset: { leaseUntil: '', nextAttemptAt: '' },
      },
    );
    return result.matchedCount === 1;
  }

  async defer(
    workspaceId: string,
    key: string,
    nextAttemptAt: Date,
    now = new Date(),
  ): Promise<boolean> {
    const result = await this.collection().updateOne(
      { workspaceId, provider: 'pigeon', operation: 'message.send', key, state: 'processing' },
      {
        $set: { state: 'queued', nextAttemptAt, updatedAt: now },
        $unset: { leaseUntil: '' },
      },
    );
    return result.matchedCount === 1;
  }

  private collection() {
    return this.database.collection<IdempotencyDocument>(COLLECTIONS.idempotencyKeys);
  }
}
