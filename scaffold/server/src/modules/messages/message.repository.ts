import { ObjectId, type Db, type Filter } from 'mongodb';
import { COLLECTIONS } from '../../shared/database/collections.js';
import { isDuplicateKeyError } from '../../shared/database/mongo-errors.js';
import type { ConversationDocument } from '../conversations/conversation.types.js';
import type {
  Message,
  MessageDocument,
  MessagePageCursor,
  MessageDeliveryStatus,
  StoredMessage,
} from './message.types.js';

function toMessage(document: MessageDocument): Message {
  return {
    id: document._id,
    workspaceId: document.workspaceId,
    conversationId: document.conversationId,
    direction: document.direction,
    text: document.text,
    ...(document.providerMessageId ? { providerMessageId: document.providerMessageId } : {}),
    ...(document.clientRef ? { clientRef: document.clientRef } : {}),
    deliveryStatus: document.deliveryStatus,
    ...(document.providerStatusAt ? { providerStatusAt: document.providerStatusAt } : {}),
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

export class MessageRepository {
  constructor(private readonly database: Db) {}

  async insertInbound(input: {
    workspaceId: string;
    conversationId: ObjectId;
    providerMessageId: string;
    text: string;
    occurredAt: Date;
  }): Promise<StoredMessage> {
    await this.requireConversation(input.workspaceId, input.conversationId);
    const filter = {
      workspaceId: input.workspaceId,
      providerMessageId: input.providerMessageId,
    };
    const document: MessageDocument = {
      _id: new ObjectId(),
      workspaceId: input.workspaceId,
      conversationId: input.conversationId,
      direction: 'inbound',
      text: input.text,
      providerMessageId: input.providerMessageId,
      deliveryStatus: null,
      createdAt: input.occurredAt,
      updatedAt: input.occurredAt,
    };
    return this.insertOnce(filter, document);
  }

  async insertOutbound(input: {
    workspaceId: string;
    conversationId: ObjectId;
    clientRef: string;
    text: string;
    createdAt?: Date;
  }): Promise<StoredMessage> {
    await this.requireConversation(input.workspaceId, input.conversationId);
    const createdAt = input.createdAt ?? new Date();
    const filter = { workspaceId: input.workspaceId, clientRef: input.clientRef };
    const document: MessageDocument = {
      _id: new ObjectId(),
      workspaceId: input.workspaceId,
      conversationId: input.conversationId,
      direction: 'outbound',
      text: input.text,
      clientRef: input.clientRef,
      deliveryStatus: 'queued',
      createdAt,
      updatedAt: createdAt,
    };
    return this.insertOnce(filter, document);
  }

  async findByProviderMessageId(
    workspaceId: string,
    providerMessageId: string,
  ): Promise<Message | null> {
    const message = await this.collection().findOne({ workspaceId, providerMessageId });
    return message ? toMessage(message) : null;
  }

  async listForConversation(
    workspaceId: string,
    conversationId: ObjectId,
    limit: number,
    after?: MessagePageCursor,
  ): Promise<Message[]> {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new RangeError('Message page limit must be a positive integer.');
    }

    await this.requireConversation(workspaceId, conversationId);
    const filter: Filter<MessageDocument> = { workspaceId, conversationId };
    if (after) {
      filter.$or = [
        { createdAt: { $gt: after.createdAt } },
        { createdAt: after.createdAt, _id: { $gt: after.id } },
      ];
    }

    const messages = await this.collection()
      .find(filter)
      .sort({ createdAt: 1, _id: 1 })
      .limit(Math.min(limit, 100))
      .toArray();
    return messages.map(toMessage);
  }

  async updateDeliveryStatus(input: {
    workspaceId: string;
    clientRef?: string;
    providerMessageId?: string;
    status: Exclude<MessageDeliveryStatus, 'queued'>;
    occurredAt: Date;
  }): Promise<Message | null> {
    if (!input.clientRef && !input.providerMessageId) {
      throw new RangeError('A client reference or provider message ID is required.');
    }

    const conditions: Filter<MessageDocument>[] = [
      {
        $or: [
          { providerStatusAt: { $exists: false } },
          { providerStatusAt: { $lt: input.occurredAt } },
        ],
      },
    ];
    if (input.clientRef && input.providerMessageId) {
      conditions.push({
        $or: [
          { providerMessageId: input.providerMessageId },
          { providerMessageId: { $exists: false } },
        ],
      });
    }

    const filter: Filter<MessageDocument> = {
      workspaceId: input.workspaceId,
      direction: 'outbound',
      $and: conditions,
      ...(input.clientRef ? { clientRef: input.clientRef } : {}),
      ...(!input.clientRef && input.providerMessageId
        ? { providerMessageId: input.providerMessageId }
        : {}),
    };
    const update: {
      $set: Partial<MessageDocument>;
    } = {
      $set: {
        deliveryStatus: input.status,
        providerStatusAt: input.occurredAt,
        updatedAt: new Date(),
        ...(input.providerMessageId ? { providerMessageId: input.providerMessageId } : {}),
      },
    };
    const message = await this.collection().findOneAndUpdate(
      filter,
      update,
      { returnDocument: 'after' },
    );
    return message ? toMessage(message) : null;
  }

  async setProviderMessageId(
    workspaceId: string,
    clientRef: string,
    providerMessageId: string,
  ): Promise<boolean> {
    const result = await this.collection().updateOne(
      { workspaceId, clientRef },
      { $set: { providerMessageId, updatedAt: new Date() } },
    );
    return result.matchedCount === 1;
  }

  private async insertOnce(
    filter: Filter<MessageDocument>,
    document: MessageDocument,
  ): Promise<StoredMessage> {
    try {
      const result = await this.collection().updateOne(
        filter,
        { $setOnInsert: document },
        { upsert: true },
      );
      const message = await this.collection().findOne(filter);
      if (!message) throw new Error('Message was not persisted.');
      await this.touchConversation(message);
      return { message: toMessage(message), inserted: result.upsertedCount === 1 };
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const existing = await this.collection().findOne(filter);
      if (!existing) throw error;
      await this.touchConversation(existing);
      return { message: toMessage(existing), inserted: false };
    }
  }

  private async touchConversation(message: MessageDocument): Promise<void> {
    const result = await this.database
      .collection<ConversationDocument>(COLLECTIONS.conversations)
      .updateOne(
        { _id: message.conversationId, workspaceId: message.workspaceId },
        {
          $max: { lastActivityAt: message.createdAt },
          $set: { updatedAt: new Date() },
        },
      );
    if (result.matchedCount !== 1) {
      throw new Error('Conversation not found in the message workspace.');
    }
  }

  private async requireConversation(workspaceId: string, conversationId: ObjectId): Promise<void> {
    const conversation = await this.database
      .collection<ConversationDocument>(COLLECTIONS.conversations)
      .findOne({ _id: conversationId, workspaceId }, { projection: { _id: 1 } });
    if (!conversation) throw new Error('Conversation not found in the requested workspace.');
  }

  private collection() {
    return this.database.collection<MessageDocument>(COLLECTIONS.messages);
  }
}
