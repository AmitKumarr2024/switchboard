import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Db } from 'mongodb';
import type { Redis } from 'ioredis';
import { config } from '../../../config.js';
import { ConversationRepository } from '../../conversations/conversation.repository.js';
import { MessageRepository } from '../../messages/message.repository.js';
import { PigeonEventRepository } from './pigeon-event.repository.js';
import type {
  PigeonInboundMessageEvent,
  PigeonMessageStatusEvent,
  PigeonWebhookEvent,
} from './pigeon-event.types.js';
import { WorkspaceRepository } from '../../workspaces/workspace.repository.js';
import { WorkspaceEventService } from '../../../services/workspace-event.service.js';

const signatureToleranceSeconds = 5 * 60;
const eventProcessingLeaseMilliseconds = 12_000;

export class PigeonWebhookRequestError extends Error {
  constructor(
    readonly status: 400 | 401,
    message: string,
  ) {
    super(message);
    this.name = 'PigeonWebhookRequestError';
  }
}

export interface VerifiedPigeonWebhook {
  event: PigeonWebhookEvent;
  occurredAt: Date;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requiredString(
  value: unknown,
  field: string,
  status: 400 | 401 = 400,
): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new PigeonWebhookRequestError(status, `Pigeon webhook ${field} is invalid.`);
  }
  return value;
}

function verifySignature(rawBody: Buffer, header: string | undefined, secret: string): void {
  if (!header) {
    throw new PigeonWebhookRequestError(401, 'Pigeon webhook signature is required.');
  }

  const match = /^t=(0|[1-9]\d*),v1=([a-fA-F0-9]{64})$/.exec(header);
  if (!match) {
    throw new PigeonWebhookRequestError(401, 'Pigeon webhook signature is invalid.');
  }

  const timestamp = Number(match[1]);
  if (!Number.isSafeInteger(timestamp)) {
    throw new PigeonWebhookRequestError(401, 'Pigeon webhook signature is invalid.');
  }

  const expected = createHmac('sha256', secret)
    .update(match[1])
    .update('.')
    .update(rawBody)
    .digest();
  const supplied = Buffer.from(match[2], 'hex');
  if (!timingSafeEqual(expected, supplied)) {
    throw new PigeonWebhookRequestError(401, 'Pigeon webhook signature is invalid.');
  }

  const now = Math.floor(Date.now() / 1_000);
  if (Math.abs(now - timestamp) > signatureToleranceSeconds) {
    throw new PigeonWebhookRequestError(401, 'Pigeon webhook timestamp is outside the allowed window.');
  }
}

function parseInboundEvent(
  envelope: { id: string; workspace: string; occurred_at: string },
  value: unknown,
): PigeonInboundMessageEvent {
  if (!isRecord(value)) {
    throw new PigeonWebhookRequestError(400, 'Pigeon inbound message data is invalid.');
  }
  const messageId = requiredString(value.message_id, 'message_id');
  const from = requiredString(value.from, 'from');
  if (typeof value.text !== 'string') {
    throw new PigeonWebhookRequestError(400, 'Pigeon inbound message text is invalid.');
  }

  return {
    ...envelope,
    type: 'message.inbound',
    data: { message_id: messageId, from, text: value.text },
  };
}

function parseStatusEvent(
  envelope: { id: string; workspace: string; occurred_at: string },
  value: unknown,
): PigeonMessageStatusEvent {
  if (!isRecord(value)) {
    throw new PigeonWebhookRequestError(400, 'Pigeon message status data is invalid.');
  }
  const messageId = requiredString(value.message_id, 'message_id');
  const clientRef = requiredString(value.client_ref, 'client_ref');
  if (value.status !== 'sent' && value.status !== 'delivered' && value.status !== 'failed') {
    throw new PigeonWebhookRequestError(400, 'Pigeon message status is invalid.');
  }

  return {
    ...envelope,
    type: 'message.status',
    data: { message_id: messageId, client_ref: clientRef, status: value.status },
  };
}

export function verifyAndParsePigeonWebhook(input: {
  rawBody: Buffer | undefined;
  signatureHeader: string | undefined;
  eventIdHeader: string | undefined;
  secret: string;
}): VerifiedPigeonWebhook {
  if (!input.signatureHeader) {
    throw new PigeonWebhookRequestError(401, 'Pigeon webhook signature is required.');
  }
  if (!input.rawBody) {
    throw new PigeonWebhookRequestError(401, 'Pigeon webhook signature is invalid.');
  }
  verifySignature(input.rawBody, input.signatureHeader, input.secret);

  let decoded: unknown;
  try {
    decoded = JSON.parse(input.rawBody.toString('utf8')) as unknown;
  } catch {
    throw new PigeonWebhookRequestError(400, 'Pigeon webhook body is not valid JSON.');
  }
  if (!isRecord(decoded)) {
    throw new PigeonWebhookRequestError(400, 'Pigeon webhook body is invalid.');
  }

  const id = requiredString(decoded.id, 'event id');
  const type = requiredString(decoded.type, 'event type');
  const workspace = requiredString(decoded.workspace, 'workspace');
  const occurredAt = requiredString(decoded.occurred_at, 'occurred_at');
  const eventIdHeader = requiredString(input.eventIdHeader, 'event id header');
  if (eventIdHeader !== id) {
    throw new PigeonWebhookRequestError(400, 'Pigeon webhook event identifiers do not match.');
  }

  const occurredAtDate = new Date(occurredAt);
  if (!Number.isFinite(occurredAtDate.getTime())) {
    throw new PigeonWebhookRequestError(400, 'Pigeon webhook occurred_at is invalid.');
  }

  const envelope = { id, workspace, occurred_at: occurredAt };
  let event: PigeonWebhookEvent;
  if (type === 'message.inbound') {
    event = parseInboundEvent(envelope, decoded.data);
  } else if (type === 'message.status') {
    event = parseStatusEvent(envelope, decoded.data);
  } else {
    event = { ...envelope, type, ...(decoded.data !== undefined ? { data: decoded.data } : {}) };
  }

  return { event, occurredAt: occurredAtDate };
}

export class PigeonWebhookService {
  private readonly events: PigeonEventRepository;
  private readonly workspaces: WorkspaceRepository;
  private readonly conversations: ConversationRepository;
  private readonly messages: MessageRepository;
  private readonly workspaceEvents: WorkspaceEventService;

  constructor(private readonly database: Db, redis: Redis) {
    this.events = new PigeonEventRepository(database);
    this.workspaces = new WorkspaceRepository(database);
    this.conversations = new ConversationRepository(database);
    this.messages = new MessageRepository(database);
    this.workspaceEvents = new WorkspaceEventService(redis);
  }

  async process(input: VerifiedPigeonWebhook): Promise<void> {
    const stored = await this.events.storeOnce({
      eventId: input.event.id,
      payload: input.event,
    });
    if (stored.event.state === 'processed') return;

    const claimed = await this.events.claimForProcessing(
      input.event.id,
      new Date(),
      eventProcessingLeaseMilliseconds,
    );
    if (!claimed) {
      const current = await this.events.findByEventId(input.event.id);
      if (current?.state === 'processed') return;
      throw new Error('Pigeon webhook event is already being processed.');
    }

    try {
      await this.processEvent(input);
      const markedProcessed = await this.events.markProcessed(input.event.id);
      if (!markedProcessed) {
        const current = await this.events.findByEventId(input.event.id);
        if (current?.state !== 'processed') {
          throw new Error('Pigeon webhook event processing state could not be completed.');
        }
      }
    } catch (error) {
      try {
        await this.events.markFailed(input.event.id, error);
      } catch (markFailedError) {
        throw new AggregateError(
          [error, markFailedError],
          'Pigeon webhook processing and retry-state persistence both failed.',
        );
      }
      throw error;
    }
  }

  private async processEvent(input: VerifiedPigeonWebhook): Promise<void> {
    const { event, occurredAt } = input;
    if (event.type !== 'message.inbound' && event.type !== 'message.status') return;

    const pigeonApiKey = config.pigeon.apiKeys[event.workspace];
    if (!pigeonApiKey) return;
    await this.workspaces.ensureWorkspace(event.workspace, pigeonApiKey);

    if (event.type === 'message.inbound') {
      const inbound = event as PigeonInboundMessageEvent;
      const previousConversation = await this.conversations.findByContact(
        event.workspace,
        inbound.data.from,
      );
      const conversation = await this.conversations.upsertForContact(
        event.workspace,
        inbound.data.from,
        occurredAt,
      );
      if (!previousConversation) {
        await this.workspaceEvents.publish(
          event.workspace,
          `conversation.created:${event.workspace}:${inbound.data.from}`,
          {
            type: 'conversation.created',
            contact: inbound.data.from,
            conversation_id: conversation.id.toHexString(),
          },
        );
      }
      await this.messages.insertInbound({
        workspaceId: event.workspace,
        conversationId: conversation.id,
        providerMessageId: inbound.data.message_id,
        text: inbound.data.text,
        occurredAt,
      });
      await this.workspaceEvents.publish(
        event.workspace,
        `pigeon:${event.id}:conversation`,
        {
          type: 'conversation.updated',
          contact: inbound.data.from,
          last_activity_at: occurredAt.toISOString(),
        },
      );
      await this.workspaceEvents.publish(
        event.workspace,
        `pigeon:${event.id}`,
        {
          type: 'message.inbound',
          contact: inbound.data.from,
          message_id: inbound.data.message_id,
        },
      );
      return;
    }

    const status = event as PigeonMessageStatusEvent;
    const updated = await this.messages.updateDeliveryStatus({
      workspaceId: event.workspace,
      clientRef: status.data.client_ref,
      providerMessageId: status.data.message_id,
      status: status.data.status,
      occurredAt,
    });
    if (updated) {
      const conversation = await this.conversations.findById(
        event.workspace,
        updated.conversationId,
      );
      if (conversation) {
        await this.workspaceEvents.publish(
          event.workspace,
          `pigeon:${event.id}`,
          {
            type: 'message.status',
            contact: conversation.contact,
            client_ref: status.data.client_ref,
            status: status.data.status,
          },
        );
      }
    }
  }
}
