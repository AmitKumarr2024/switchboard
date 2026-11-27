import { ObjectId } from 'mongodb';
import type { Db } from 'mongodb';
import type { Redis } from 'ioredis';
import { ConversationRepository } from '../modules/conversations/conversation.repository.js';
import type {
  Conversation,
  ConversationPageCursor,
  ConversationStatus,
} from '../modules/conversations/conversation.types.js';
import { MessageRepository } from '../modules/messages/message.repository.js';
import type {
  Message,
  MessagePageCursor,
} from '../modules/messages/message.types.js';
import { WorkspaceEventService } from './workspace-event.service.js';

export class ConversationService {
  private readonly conversations: ConversationRepository;
  private readonly messages: MessageRepository;
  private readonly events: WorkspaceEventService;

  constructor(database: Db, redis: Redis) {
    this.conversations = new ConversationRepository(database);
    this.messages = new MessageRepository(database);
    this.events = new WorkspaceEventService(redis);
  }

  list(
    workspaceId: string,
    limit: number,
    before?: ConversationPageCursor,
  ): Promise<Conversation[]> {
    return this.conversations.listRecent(workspaceId, limit, before);
  }

  async history(
    workspaceId: string,
    conversationId: ObjectId,
    limit: number,
    after?: MessagePageCursor,
  ): Promise<Message[] | null> {
    if (!(await this.conversations.findById(workspaceId, conversationId))) return null;
    return this.messages.listForConversation(workspaceId, conversationId, limit, after);
  }

  async claim(
    workspaceId: string,
    conversationId: ObjectId,
    agentId: string,
  ): Promise<{ claimed: boolean; conversation: Conversation | null }> {
    const conversation = await this.conversations.findById(workspaceId, conversationId);
    if (!conversation) return { claimed: false, conversation: null };
    const result = await this.claimContact(workspaceId, conversation.contact, agentId, conversation);
    return result;
  }

  async claimContact(
    workspaceId: string,
    contact: string,
    agentId: string,
    knownConversation?: Conversation,
  ): Promise<{ claimed: boolean; conversation: Conversation }> {
    const previous = knownConversation ?? await this.conversations.findByContact(workspaceId, contact);
    const result = await this.conversations.claim(workspaceId, contact, agentId);
    if (result.claimed && !previous) {
      await this.events.publish(
        workspaceId,
        `conversation.created:${workspaceId}:${contact}`,
        {
          type: 'conversation.created',
          contact,
          conversation_id: result.conversation.id.toHexString(),
        },
      );
    }
    if (result.claimed && previous?.assigneeId !== agentId) {
      await this.events.publish(
        workspaceId,
        `conversation.assigned:${workspaceId}:${result.conversation.id.toHexString()}:${agentId}`,
        {
          type: 'conversation.assigned',
          contact,
          assignee: agentId,
        },
      );
    }
    return result;
  }

  async transitionStatus(
    workspaceId: string,
    conversationId: ObjectId,
    status: ConversationStatus,
  ): Promise<{ conversation: Conversation | null; changed: boolean }> {
    const result = await this.conversations.transitionStatus(workspaceId, conversationId, status);
    if (result.changed && result.conversation) {
      await this.events.publish(
        workspaceId,
        `conversation.status:${workspaceId}:${conversationId.toHexString()}:${status}:${result.conversation.updatedAt.getTime()}`,
        {
          type: status === 'closed' ? 'conversation.closed' : 'conversation.reopened',
          contact: result.conversation.contact,
          status,
        },
      );
    }
    return result;
  }
}
