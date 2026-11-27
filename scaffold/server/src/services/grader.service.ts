import type { Db } from 'mongodb';
import type { Redis } from 'ioredis';
import { config } from '../config.js';
import { COLLECTIONS } from '../shared/database/collections.js';
import type { ConversationDocument } from '../modules/conversations/conversation.types.js';
import type { MessageDocument } from '../modules/messages/message.types.js';
import { WorkspaceRepository } from '../modules/workspaces/workspace.repository.js';
import type { WorkspaceDocument } from '../modules/workspaces/workspace.types.js';
import { ConversationService } from './conversation.service.js';
import { OutboundMessageService } from './outbound-message.service.js';

export class GraderService {
  private readonly conversations: ConversationService;
  private readonly outboundMessages: OutboundMessageService;

  constructor(
    private readonly database: Db,
    private readonly redis: Redis,
  ) {
    this.conversations = new ConversationService(database, redis);
    this.outboundMessages = new OutboundMessageService(database, redis);
  }

  async reset(): Promise<void> {
    for (const collectionName of Object.values(COLLECTIONS)) {
      await this.database.collection(collectionName).deleteMany({});
    }

    let cursor = '0';
    do {
      const [nextCursor, keys] = await this.redis.scan(
        cursor,
        'MATCH',
        'switchboard:*',
        'COUNT',
        500,
      );
      cursor = nextCursor;
      if (keys.length > 0) await this.redis.del(...keys);
    } while (cursor !== '0');
  }

  async snapshot(): Promise<{
    workspaces: Record<string, {
      contacts: Record<string, { inbound: string[]; assignee: string | null }>;
      outbound: Record<string, string>;
    }>;
  }> {
    const workspaces: Record<string, {
      contacts: Record<string, { inbound: string[]; assignee: string | null }>;
      outbound: Record<string, string>;
    }> = {};

    for (const workspaceId of Object.keys(config.pigeon.apiKeys)) {
      const contacts: Record<string, { inbound: string[]; assignee: string | null }> = {};
      const outbound: Record<string, string> = {};
      const conversations = await this.database
        .collection<ConversationDocument>(COLLECTIONS.conversations)
        .find({ workspaceId })
        .project({ _id: 1, contact: 1, assigneeId: 1 })
        .toArray();
      const contactByConversation = new Map<string, string>();

      for (const conversation of conversations) {
        contacts[conversation.contact] = {
          inbound: [],
          assignee: conversation.assigneeId,
        };
        contactByConversation.set(conversation._id.toHexString(), conversation.contact);
      }

      const messages = await this.database
        .collection<MessageDocument>(COLLECTIONS.messages)
        .find({ workspaceId })
        .sort({ createdAt: 1, providerMessageId: 1, _id: 1 })
        .toArray();
      for (const message of messages) {
        if (message.direction === 'inbound' && message.providerMessageId) {
          const contact = contactByConversation.get(message.conversationId.toHexString());
          if (contact) contacts[contact].inbound.push(message.providerMessageId);
        } else if (message.direction === 'outbound' && message.clientRef) {
          outbound[message.clientRef] = message.deliveryStatus ?? 'queued';
        }
      }

      workspaces[workspaceId] = { contacts, outbound };
    }

    return { workspaces };
  }

  async reply(input: {
    workspace: string;
    contact: string;
    text: string;
    client_ref: string;
  }) {
    return this.outboundMessages.queueReply({
      workspaceId: input.workspace,
      contact: input.contact,
      text: input.text,
      idempotencyKey: input.client_ref,
      clientRef: input.client_ref,
    });
  }

  async claim(input: { workspace: string; contact: string; agent: string }) {
    const configuredKey = config.pigeon.apiKeys[input.workspace];
    if (!configuredKey && !(await this.database
      .collection<WorkspaceDocument>(COLLECTIONS.workspaces)
      .findOne({ _id: input.workspace }, { projection: { _id: 1 } }))) {
      return null;
    }
    if (configuredKey) {
      await new WorkspaceRepository(this.database).ensureWorkspace(input.workspace, configuredKey);
    }
    return this.conversations.claimContact(input.workspace, input.contact, input.agent);
  }
}
