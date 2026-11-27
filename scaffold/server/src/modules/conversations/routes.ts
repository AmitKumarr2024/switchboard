import { ObjectId } from 'mongodb';
import { Router, type RequestHandler } from 'express';
import { getDb } from '../../db.js';
import { getRedis } from '../../redis.js';
import { requireAuthentication } from '../../middleware/authentication.js';
import { requireSameOrigin } from '../../middleware/csrf.js';
import { requireWorkspaceMember } from '../../middleware/workspace-authorization.js';
import { ConversationService } from '../../services/conversation.service.js';
import type { ConversationPageCursor } from './conversation.types.js';
import type { MessagePageCursor } from '../messages/message.types.js';

export const conversationsRouter = Router();

function positiveLimit(value: unknown, fallback: number): number | null {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 99 ? parsed : null;
}

function decodeCursor<T extends { id: ObjectId }>(
  value: unknown,
  dateField: 'lastActivityAt' | 'createdAt',
): T | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length > 512) return null;

  try {
    const decoded = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as unknown;
    if (decoded === null || typeof decoded !== 'object' || Array.isArray(decoded)) return null;
    const record = decoded as Record<string, unknown>;
    const dateValue = record[dateField];
    if (
      typeof dateValue !== 'string'
      || typeof record.id !== 'string'
      || !/^[a-fA-F0-9]{24}$/.test(record.id)
    ) {
      return null;
    }
    const date = new Date(dateValue);
    if (!Number.isFinite(date.getTime())) return null;
    return { [dateField]: date, id: new ObjectId(record.id) } as T;
  } catch {
    return null;
  }
}

function encodeCursor(value: ConversationPageCursor | MessagePageCursor): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

const listConversations: RequestHandler = async (request, response, next) => {
  try {
    const limit = positiveLimit(request.query.limit, 50);
    const before = decodeCursor<ConversationPageCursor>(request.query.before, 'lastActivityAt');
    if (limit === null || before === null) {
      response.status(400).json({ error: 'Pagination parameters are invalid.' });
      return;
    }

    const service = new ConversationService(await getDb(), getRedis());
    const page = await service.list(request.workspaceMembership!.workspaceId, limit + 1, before);
    const hasMore = page.length > limit;
    const conversations = page.slice(0, limit);
    response.status(200).json({
      conversations,
      nextCursor: hasMore && conversations.length > 0
        ? encodeCursor({
          lastActivityAt: conversations[conversations.length - 1].lastActivityAt,
          id: conversations[conversations.length - 1].id,
        })
        : null,
    });
  } catch (error) {
    next(error);
  }
};

const conversationHistory: RequestHandler = async (request, response, next) => {
  try {
    const limit = positiveLimit(request.query.limit, 50);
    const after = decodeCursor<MessagePageCursor>(request.query.after, 'createdAt');
    if (
      limit === null
      || after === null
      || typeof request.params.conversationId !== 'string'
      || !/^[a-fA-F0-9]{24}$/.test(request.params.conversationId)
    ) {
      response.status(400).json({ error: 'Conversation history parameters are invalid.' });
      return;
    }

    const service = new ConversationService(await getDb(), getRedis());
    const messages = await service.history(
      request.workspaceMembership!.workspaceId,
      new ObjectId(request.params.conversationId),
      limit + 1,
      after,
    );
    if (!messages) {
      response.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const hasMore = messages.length > limit;
    const page = messages.slice(0, limit);
    response.status(200).json({
      messages: page,
      nextCursor: hasMore && page.length > 0
        ? encodeCursor({ createdAt: page[page.length - 1].createdAt, id: page[page.length - 1].id })
        : null,
    });
  } catch (error) {
    next(error);
  }
};

const claimConversation: RequestHandler = async (request, response, next) => {
  try {
    const session = request.authSession;
    if (!session) {
      response.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (
      typeof request.params.conversationId !== 'string'
      || !/^[a-fA-F0-9]{24}$/.test(request.params.conversationId)
    ) {
      response.status(400).json({ error: 'Conversation ID is invalid.' });
      return;
    }

    const service = new ConversationService(await getDb(), getRedis());
    const result = await service.claim(
      request.workspaceMembership!.workspaceId,
      new ObjectId(request.params.conversationId),
      session.sub,
    );
    if (!result.conversation) {
      response.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    if (!result.claimed) {
      response.status(409).json({ error: 'Conversation is already claimed by another agent.' });
      return;
    }
    response.status(200).json({ conversation: result.conversation });
  } catch (error) {
    next(error);
  }
};

function statusHandler(status: 'open' | 'closed'): RequestHandler {
  return async (request, response, next) => {
    try {
      if (
        typeof request.params.conversationId !== 'string'
        || !/^[a-fA-F0-9]{24}$/.test(request.params.conversationId)
      ) {
        response.status(400).json({ error: 'Conversation ID is invalid.' });
        return;
      }

      const service = new ConversationService(await getDb(), getRedis());
      const result = await service.transitionStatus(
        request.workspaceMembership!.workspaceId,
        new ObjectId(request.params.conversationId),
        status,
      );
      if (!result.conversation) {
        response.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      response.status(200).json({ conversation: result.conversation });
    } catch (error) {
      next(error);
    }
  };
}

conversationsRouter.get('/', requireAuthentication, requireWorkspaceMember, listConversations);
conversationsRouter.get(
  '/:conversationId/messages',
  requireAuthentication,
  requireWorkspaceMember,
  conversationHistory,
);
conversationsRouter.post(
  '/:conversationId/claim',
  requireAuthentication,
  requireWorkspaceMember,
  requireSameOrigin,
  claimConversation,
);
conversationsRouter.post(
  '/:conversationId/close',
  requireAuthentication,
  requireWorkspaceMember,
  requireSameOrigin,
  statusHandler('closed'),
);
conversationsRouter.post(
  '/:conversationId/reopen',
  requireAuthentication,
  requireWorkspaceMember,
  requireSameOrigin,
  statusHandler('open'),
);
