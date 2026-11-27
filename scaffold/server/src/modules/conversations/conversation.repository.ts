import { ObjectId, type Db, type Filter } from 'mongodb';
import { COLLECTIONS } from '../../shared/database/collections.js';
import type {
  Conversation,
  ConversationClaimResult,
  ConversationDocument,
  ConversationPageCursor,
  ConversationStatus,
} from './conversation.types.js';
import { isDuplicateKeyError } from '../../shared/database/mongo-errors.js';

function toConversation(document: ConversationDocument): Conversation {
  return {
    id: document._id,
    workspaceId: document.workspaceId,
    contact: document.contact,
    status: document.status,
    assigneeId: document.assigneeId,
    createdAt: document.createdAt,
    lastActivityAt: document.lastActivityAt,
    updatedAt: document.updatedAt,
  };
}

export class ConversationRepository {
  constructor(private readonly database: Db) {}

  async findById(workspaceId: string, id: ObjectId): Promise<Conversation | null> {
    const conversation = await this.collection().findOne({ _id: id, workspaceId });
    return conversation ? toConversation(conversation) : null;
  }

  async findByContact(workspaceId: string, contact: string): Promise<Conversation | null> {
    const conversation = await this.collection().findOne({ workspaceId, contact });
    return conversation ? toConversation(conversation) : null;
  }

  async upsertForContact(
    workspaceId: string,
    contact: string,
    activityAt = new Date(),
  ): Promise<Conversation> {
    const filter = { workspaceId, contact };
    const update = {
      $setOnInsert: {
        workspaceId,
        contact,
        status: 'open' as const,
        assigneeId: null,
        createdAt: activityAt,
      },
      $max: { lastActivityAt: activityAt },
      $set: { updatedAt: new Date() },
    };

    try {
      await this.collection().updateOne(filter, update, { upsert: true });
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      await this.collection().updateOne(filter, { $max: { lastActivityAt: activityAt } });
    }

    const conversation = await this.collection().findOne(filter);
    if (!conversation) throw new Error('Conversation was not persisted.');
    return toConversation(conversation);
  }

  async listRecent(
    workspaceId: string,
    limit: number,
    before?: ConversationPageCursor,
  ): Promise<Conversation[]> {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new RangeError('Conversation page limit must be a positive integer.');
    }

    const filter: Filter<ConversationDocument> = { workspaceId };
    if (before) {
      filter.$or = [
        { lastActivityAt: { $lt: before.lastActivityAt } },
        { lastActivityAt: before.lastActivityAt, _id: { $lt: before.id } },
      ];
    }

    const documents = await this.collection()
      .find(filter)
      .sort({ lastActivityAt: -1, _id: -1 })
      .limit(Math.min(limit, 100))
      .toArray();
    return documents.map(toConversation);
  }

  async claim(
    workspaceId: string,
    contact: string,
    agentId: string,
    now = new Date(),
  ): Promise<ConversationClaimResult> {
    const claimableFilter: Filter<ConversationDocument> = {
      workspaceId,
      contact,
      $or: [
        { assigneeId: null },
        { assigneeId: { $exists: false } },
        { assigneeId: agentId },
      ],
    };

    const current = await this.collection().findOneAndUpdate(
      claimableFilter,
      { $set: { assigneeId: agentId, updatedAt: now } },
      { returnDocument: 'after' },
    );
    if (current) return { claimed: true, conversation: toConversation(current) };

    const newConversation: ConversationDocument = {
      _id: new ObjectId(),
      workspaceId,
      contact,
      status: 'open',
      assigneeId: agentId,
      createdAt: now,
      lastActivityAt: now,
      updatedAt: now,
    };

    try {
      await this.collection().insertOne(newConversation);
      return { claimed: true, conversation: toConversation(newConversation) };
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
    }

    const racedClaim = await this.collection().findOneAndUpdate(
      claimableFilter,
      { $set: { assigneeId: agentId, updatedAt: now } },
      { returnDocument: 'after' },
    );
    if (racedClaim) return { claimed: true, conversation: toConversation(racedClaim) };

    const existing = await this.collection().findOne({ workspaceId, contact });
    if (!existing) throw new Error('Conversation claim raced with a missing conversation.');
    return {
      claimed: existing.assigneeId === agentId,
      conversation: toConversation(existing),
    };
  }

  async setStatus(
    workspaceId: string,
    id: ObjectId,
    status: ConversationStatus,
    now = new Date(),
  ): Promise<boolean> {
    const result = await this.collection().updateOne(
      { workspaceId, _id: id },
      { $set: { status, updatedAt: now } },
    );
    return result.matchedCount === 1;
  }

  async transitionStatus(
    workspaceId: string,
    id: ObjectId,
    status: ConversationStatus,
    now = new Date(),
  ): Promise<{ conversation: Conversation | null; changed: boolean }> {
    const previousStatus: ConversationStatus = status === 'closed' ? 'open' : 'closed';
    const updated = await this.collection().findOneAndUpdate(
      { workspaceId, _id: id, status: previousStatus },
      { $set: { status, updatedAt: now } },
      { returnDocument: 'after' },
    );
    if (updated) return { conversation: toConversation(updated), changed: true };

    const current = await this.findById(workspaceId, id);
    return { conversation: current, changed: false };
  }

  private collection() {
    return this.database.collection<ConversationDocument>(COLLECTIONS.conversations);
  }
}
