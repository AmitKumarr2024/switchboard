import { createHash } from 'node:crypto';
import type { Db } from 'mongodb';
import type { Redis } from 'ioredis';
import { config } from '../config.js';
import { ConversationRepository } from '../modules/conversations/conversation.repository.js';
import { IdempotencyRepository } from '../modules/messages/idempotency.repository.js';
import type { IdempotencyRecord, PigeonSendRequest } from '../modules/messages/idempotency.types.js';
import { MessageRepository } from '../modules/messages/message.repository.js';
import type { Message } from '../modules/messages/message.types.js';
import { WorkspaceRepository } from '../modules/workspaces/workspace.repository.js';
import { WorkspaceEventService } from './workspace-event.service.js';

const workerLeaseMilliseconds = 30_000;
const workerPollMilliseconds = 500;
const workerRequestTimeoutMilliseconds = 20_000;

const takePigeonTokenScript = `
local now = tonumber(ARGV[1])
local capacity = tonumber(ARGV[2])
local refill = tonumber(ARGV[3])
local cooldownUntil = tonumber(redis.call('GET', KEYS[2]) or '0')
if cooldownUntil > now then
  return {0, math.ceil((cooldownUntil - now) / 1000)}
end
local tokens = tonumber(redis.call('HGET', KEYS[1], 'tokens') or capacity)
local updatedAt = tonumber(redis.call('HGET', KEYS[1], 'updatedAt') or now)
tokens = math.min(capacity, tokens + math.max(0, now - updatedAt) * refill / 1000)
if tokens < 1 then
  local untilAt = now + 2000
  redis.call('SET', KEYS[2], untilAt, 'PX', 2000)
  redis.call('HSET', KEYS[1], 'tokens', tokens, 'updatedAt', now)
  redis.call('EXPIRE', KEYS[1], 3600)
  return {0, 2}
end
tokens = tokens - 1
redis.call('HSET', KEYS[1], 'tokens', tokens, 'updatedAt', now)
redis.call('EXPIRE', KEYS[1], 3600)
return {1, 0}
`;

function workspaceKey(workspaceId: string): string {
  return Buffer.from(workspaceId, 'utf8').toString('base64url');
}

function parseRetryAfter(response: Response): number {
  const raw = response.headers.get('retry-after');
  if (!raw || !/^\d+(?:\.\d+)?$/.test(raw)) return 2_000;
  return Math.max(100, Math.min(60_000, Math.ceil(Number(raw) * 1_000)));
}

function retryDelay(attempts: number): number {
  return Math.min(15_000, 1_000 * (2 ** Math.min(Math.max(attempts - 1, 0), 4)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export class OutboundMessageError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'OutboundMessageError';
  }
}

export interface QueueReplyInput {
  workspaceId: string;
  contact: string;
  text: string;
  idempotencyKey?: string;
  clientRef?: string;
}

export interface QueuedReply {
  message: Message;
  created: boolean;
}

export class OutboundMessageService {
  private readonly workspaces: WorkspaceRepository;
  private readonly conversations: ConversationRepository;
  private readonly messages: MessageRepository;
  private readonly idempotency: IdempotencyRepository;
  private readonly events: WorkspaceEventService;

  constructor(private readonly database: Db, redis: Redis) {
    this.workspaces = new WorkspaceRepository(database);
    this.conversations = new ConversationRepository(database);
    this.messages = new MessageRepository(database);
    this.idempotency = new IdempotencyRepository(database);
    this.events = new WorkspaceEventService(redis);
  }

  async queueReply(input: QueueReplyInput): Promise<QueuedReply> {
    const key = input.idempotencyKey ?? input.clientRef;
    if (!key) {
      throw new OutboundMessageError(400, 'An Idempotency-Key is required.');
    }

    const clientRef = input.clientRef ?? `sw_${createHash('sha256')
      .update(input.workspaceId)
      .update('\0')
      .update(key)
      .digest('hex')}`;
    const request: PigeonSendRequest = {
      to: input.contact,
      text: input.text,
      client_ref: clientRef,
    };

    const configuredKey = config.pigeon.apiKeys[input.workspaceId];
    if (!(await this.workspaces.findById(input.workspaceId))) {
      if (!configuredKey) {
        throw new OutboundMessageError(404, 'Workspace not found.');
      }
      await this.workspaces.ensureWorkspace(input.workspaceId, configuredKey);
    }
    const apiKey = await this.workspaces.getPigeonApiKey(input.workspaceId);
    if (!apiKey) {
      throw new OutboundMessageError(409, 'Pigeon is not configured for this workspace.');
    }

    const { record, created } = await this.idempotency.createOrGet({
      workspaceId: input.workspaceId,
      key,
      request,
    });
    if (
      record.request.to !== request.to
      || record.request.text !== request.text
      || record.request.client_ref !== request.client_ref
    ) {
      throw new OutboundMessageError(409, 'Idempotency key was already used for a different reply.');
    }

    const previousConversation = await this.conversations.findByContact(
      input.workspaceId,
      input.contact,
    );
    const conversation = await this.conversations.upsertForContact(
      input.workspaceId,
      input.contact,
      record.createdAt,
    );
    if (!previousConversation) {
      await this.events.publish(
        input.workspaceId,
        `conversation.created:${input.workspaceId}:${input.contact}`,
        {
          type: 'conversation.created',
          contact: input.contact,
          conversation_id: conversation.id.toHexString(),
        },
      );
    }
    const stored = await this.messages.insertOutbound({
      workspaceId: input.workspaceId,
      conversationId: conversation.id,
      clientRef: record.request.client_ref,
      text: record.request.text,
      createdAt: record.createdAt,
    });
    await this.events.publish(
      input.workspaceId,
      `outbound:${input.workspaceId}:${record.request.client_ref}`,
      {
        type: 'message.outbound',
        contact: input.contact,
        client_ref: record.request.client_ref,
        status: 'queued',
      },
    );
    return { message: stored.message, created: created && stored.inserted };
  }
}

class SharedPigeonRateLimiter {
  constructor(private readonly redis: Redis) {}

  async reserve(workspaceId: string): Promise<{ allowed: boolean; retryAfterMs: number }> {
    const encodedWorkspace = workspaceKey(workspaceId);
    const result: unknown = await this.redis.eval(
      takePigeonTokenScript,
      2,
      `switchboard:pigeon:bucket:${encodedWorkspace}`,
      `switchboard:pigeon:cooldown:${encodedWorkspace}`,
      Date.now(),
      8,
      4,
    );
    if (!Array.isArray(result) || result.length < 2) {
      throw new Error('Pigeon rate limiter returned an invalid response.');
    }
    return {
      allowed: Number(result[0]) === 1,
      retryAfterMs: Math.max(0, Number(result[1]) || 0) * 1_000,
    };
  }

  async recordProviderLimit(workspaceId: string, retryAfterMs: number): Promise<void> {
    const encodedWorkspace = workspaceKey(workspaceId);
    const now = Date.now();
    const duration = Math.max(100, retryAfterMs);
    await this.redis
      .multi()
      .set(`switchboard:pigeon:cooldown:${encodedWorkspace}`, now + duration, 'PX', duration)
      .hset(`switchboard:pigeon:bucket:${encodedWorkspace}`, 'tokens', '0', 'updatedAt', now)
      .expire(`switchboard:pigeon:bucket:${encodedWorkspace}`, 3600)
      .exec();
  }
}

export class OutboundMessageWorker {
  private readonly idempotency: IdempotencyRepository;
  private readonly workspaces: WorkspaceRepository;
  private readonly conversations: ConversationRepository;
  private readonly messages: MessageRepository;
  private readonly rateLimiter: SharedPigeonRateLimiter;
  private readonly events: WorkspaceEventService;
  private running = false;
  private loopTask: Promise<void> | undefined;

  constructor(
    private readonly database: Db,
    private readonly redis: Redis,
  ) {
    this.idempotency = new IdempotencyRepository(database);
    this.workspaces = new WorkspaceRepository(database);
    this.conversations = new ConversationRepository(database);
    this.messages = new MessageRepository(database);
    this.rateLimiter = new SharedPigeonRateLimiter(redis);
    this.events = new WorkspaceEventService(redis);
  }

  start(): void {
    if (this.loopTask) return;
    this.running = true;
    this.loopTask = this.run();
  }

  async stop(): Promise<void> {
    this.running = false;
    await this.loopTask;
    this.loopTask = undefined;
  }

  private async run(): Promise<void> {
    while (this.running) {
      try {
        const ready = await this.idempotency.listReady(new Date(), 50);
        await Promise.all(ready.map((record) => this.send(record)));
      } catch (error) {
        console.error('Outbound worker batch failed.', {
          errorName: error instanceof Error ? error.name : 'NonErrorFailure',
        });
      }
      await new Promise((resolve) => setTimeout(resolve, workerPollMilliseconds));
    }
  }

  private async send(candidate: IdempotencyRecord): Promise<void> {
    const now = new Date();
    const claimed = await this.idempotency.claimForSending(
      candidate.workspaceId,
      candidate.key,
      now,
      workerLeaseMilliseconds,
    );
    if (!claimed) return;

    try {
      const workspace = await this.workspaces.findById(claimed.workspaceId);
      const apiKey = workspace
        ? await this.workspaces.getPigeonApiKey(claimed.workspaceId)
        : null;
      if (!apiKey) {
        await this.reject(claimed);
        return;
      }

      await this.ensureOutboundMessage(claimed);
      await this.events.publish(
        claimed.workspaceId,
        `outbound:${claimed.workspaceId}:${claimed.request.client_ref}`,
        {
          type: 'message.outbound',
          contact: claimed.request.to,
          client_ref: claimed.request.client_ref,
          status: 'queued',
        },
      );

      const rate = await this.rateLimiter.reserve(claimed.workspaceId);
      if (!rate.allowed) {
        await this.idempotency.defer(
          claimed.workspaceId,
          claimed.key,
          new Date(Date.now() + rate.retryAfterMs),
        );
        return;
      }

      const response = await fetch(`${config.pigeon.url.replace(/\/+$/, '')}/v1/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': claimed.key,
        },
        body: JSON.stringify(claimed.request),
        signal: AbortSignal.timeout(workerRequestTimeoutMilliseconds),
        redirect: 'error',
      });

      if (response.status === 429) {
        const delay = parseRetryAfter(response);
        await this.rateLimiter.recordProviderLimit(claimed.workspaceId, delay);
        await response.arrayBuffer();
        await this.idempotency.defer(
          claimed.workspaceId,
          claimed.key,
          new Date(Date.now() + delay),
        );
        return;
      }
      if (response.status === 503 || response.status >= 500) {
        await response.arrayBuffer();
        await this.deferAfterFailure(claimed);
        return;
      }
      if (!response.ok) {
        await response.arrayBuffer();
        await this.reject(claimed);
        return;
      }

      const providerResponse: unknown = await response.json();
      if (
        !isRecord(providerResponse)
        || typeof providerResponse.id !== 'string'
        || providerResponse.status !== 'accepted'
      ) {
        await this.deferAfterFailure(claimed);
        return;
      }

      await this.idempotency.markAccepted(
        claimed.workspaceId,
        claimed.key,
        providerResponse.id,
      );
      await this.messages.setProviderMessageId(
        claimed.workspaceId,
        claimed.request.client_ref,
        providerResponse.id,
      );
    } catch (error) {
      await this.deferAfterFailure(claimed);
      console.error('Pigeon send attempt failed; the same idempotent request will be retried.', {
        errorName: error instanceof Error ? error.name : 'NonErrorFailure',
      });
    }
  }

  private async ensureOutboundMessage(record: IdempotencyRecord): Promise<void> {
    const previousConversation = await this.conversations.findByContact(
      record.workspaceId,
      record.request.to,
    );
    const conversation = await this.conversations.upsertForContact(
      record.workspaceId,
      record.request.to,
      record.createdAt,
    );
    if (!previousConversation) {
      await this.events.publish(
        record.workspaceId,
        `conversation.created:${record.workspaceId}:${record.request.to}`,
        {
          type: 'conversation.created',
          contact: record.request.to,
          conversation_id: conversation.id.toHexString(),
        },
      );
    }
    await this.messages.insertOutbound({
      workspaceId: record.workspaceId,
      conversationId: conversation.id,
      clientRef: record.request.client_ref,
      text: record.request.text,
      createdAt: record.createdAt,
    });
  }

  private async reject(record: IdempotencyRecord): Promise<void> {
    const message = await this.messages.updateDeliveryStatus({
      workspaceId: record.workspaceId,
      clientRef: record.request.client_ref,
      status: 'failed',
      occurredAt: new Date(),
    });
    if (!message) throw new Error('Rejected outbound message was not found.');

    const conversation = await this.conversations.findById(
      record.workspaceId,
      message.conversationId,
    );
    if (conversation) {
      await this.events.publish(
        record.workspaceId,
        `message.rejected:${record.workspaceId}:${record.request.client_ref}`,
        {
          type: 'message.status',
          contact: conversation.contact,
          client_ref: record.request.client_ref,
          status: 'failed',
        },
      );
    }
    await this.idempotency.markRejected(record.workspaceId, record.key);
  }

  private async deferAfterFailure(record: IdempotencyRecord): Promise<void> {
    await this.idempotency.markFailed(
      record.workspaceId,
      record.key,
      new Date(Date.now() + retryDelay(record.attempts)),
    );
  }
}
