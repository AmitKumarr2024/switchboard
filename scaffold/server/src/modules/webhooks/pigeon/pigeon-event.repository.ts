import { ObjectId, type Db, type Filter } from 'mongodb';
import { COLLECTIONS } from '../../../shared/database/collections.js';
import { isDuplicateKeyError } from '../../../shared/database/mongo-errors.js';
import type {
  PigeonEventDocument,
  PigeonEventRecord,
  PigeonWebhookEvent,
} from './pigeon-event.types.js';

const secretField = /(?:api.?key|authorization|password|secret|signature|token)/i;
const secretValue = /\b(?:pk|sk|whsec)_[A-Za-z0-9_-]+\b|\bBearer\s+\S+/gi;

function sanitizeValue(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(secretValue, '[REDACTED]');
  if (Array.isArray(value)) return value.map(sanitizeValue);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key,
        secretField.test(key) ? '[REDACTED]' : sanitizeValue(entry),
      ]),
    );
  }
  return value;
}

function sanitizePayload(event: PigeonWebhookEvent): PigeonWebhookEvent {
  return {
    id: event.id,
    type: event.type,
    workspace: event.workspace,
    occurred_at: event.occurred_at,
    ...(event.data !== undefined ? { data: sanitizeValue(event.data) } : {}),
  };
}

function toRecord(document: PigeonEventDocument): PigeonEventRecord {
  return {
    id: document._id,
    eventId: document.eventId,
    payload: document.payload,
    state: document.state,
    attempts: document.attempts,
    receivedAt: document.receivedAt,
    ...(document.processingStartedAt
      ? { processingStartedAt: document.processingStartedAt }
      : {}),
    ...(document.leaseUntil ? { leaseUntil: document.leaseUntil } : {}),
    ...(document.processedAt ? { processedAt: document.processedAt } : {}),
    ...(document.lastErrorName ? { lastErrorName: document.lastErrorName } : {}),
  };
}

function safeErrorName(error: unknown): string {
  const name = error instanceof Error ? error.name : 'NonErrorFailure';
  return name.replace(secretValue, '[REDACTED]').slice(0, 100);
}

export class PigeonEventRepository {
  constructor(private readonly database: Db) {}

  async storeOnce(input: {
    eventId: string;
    payload: PigeonWebhookEvent;
    receivedAt?: Date;
  }): Promise<{ event: PigeonEventRecord; inserted: boolean }> {
    const receivedAt = input.receivedAt ?? new Date();
    const filter = { eventId: input.eventId };
    const document: PigeonEventDocument = {
      _id: new ObjectId(),
      eventId: input.eventId,
      payload: sanitizePayload(input.payload),
      state: 'received',
      attempts: 0,
      receivedAt,
    };

    try {
      const result = await this.collection().updateOne(
        filter,
        { $setOnInsert: document },
        { upsert: true },
      );
      const event = await this.collection().findOne(filter);
      if (!event) throw new Error('Pigeon event was not persisted.');
      return { event: toRecord(event), inserted: result.upsertedCount === 1 };
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const existing = await this.collection().findOne(filter);
      if (!existing) throw error;
      return { event: toRecord(existing), inserted: false };
    }
  }

  async findByEventId(eventId: string): Promise<PigeonEventRecord | null> {
    const event = await this.collection().findOne({ eventId });
    return event ? toRecord(event) : null;
  }

  async claimForProcessing(
    eventId: string,
    now = new Date(),
    leaseMilliseconds = 30_000,
  ): Promise<PigeonEventRecord | null> {
    if (!Number.isInteger(leaseMilliseconds) || leaseMilliseconds < 1) {
      throw new RangeError('Pigeon event lease must be a positive integer.');
    }

    const filter: Filter<PigeonEventDocument> = {
      eventId,
      $or: [
        { state: 'received' },
        { state: 'failed' },
        { state: 'processing', leaseUntil: { $lte: now } },
      ],
    };
    const claimed = await this.collection().findOneAndUpdate(
      filter,
      {
        $set: {
          state: 'processing',
          processingStartedAt: now,
          leaseUntil: new Date(now.getTime() + leaseMilliseconds),
        },
        $inc: { attempts: 1 },
        $unset: { lastErrorName: '' },
      },
      { returnDocument: 'after' },
    );
    return claimed ? toRecord(claimed) : null;
  }

  async markProcessed(eventId: string, now = new Date()): Promise<boolean> {
    const result = await this.collection().updateOne(
      { eventId, state: 'processing' },
      {
        $set: { state: 'processed', processedAt: now },
        $unset: { leaseUntil: '', lastErrorName: '' },
      },
    );
    return result.matchedCount === 1;
  }

  async markFailed(eventId: string, error: unknown): Promise<boolean> {
    const result = await this.collection().updateOne(
      { eventId, state: 'processing' },
      {
        $set: { state: 'failed', lastErrorName: safeErrorName(error) },
        $unset: { leaseUntil: '' },
      },
    );
    return result.matchedCount === 1;
  }

  private collection() {
    return this.database.collection<PigeonEventDocument>(COLLECTIONS.pigeonEvents);
  }
}
