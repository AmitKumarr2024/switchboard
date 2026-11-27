import { Router, type RequestHandler } from 'express';
import { getDb } from '../../db.js';
import { getRedis } from '../../redis.js';
import { requireAuthentication } from '../../middleware/authentication.js';
import { requireSameOrigin } from '../../middleware/csrf.js';
import { requireWorkspaceMember } from '../../middleware/workspace-authorization.js';
import { OutboundMessageError, OutboundMessageService } from '../../services/outbound-message.service.js';

export const messagesRouter = Router();

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

const sendReply: RequestHandler = async (request, response, next) => {
  try {
    const idempotencyKey = request.get('Idempotency-Key');
    const body = request.body as Record<string, unknown>;
    if (
      !nonEmptyString(idempotencyKey)
      || idempotencyKey.length > 200
      || !body
      || !nonEmptyString(body.contact)
      || !nonEmptyString(body.text)
    ) {
      response.status(400).json({ error: 'Contact, text, and Idempotency-Key are required.' });
      return;
    }

    const service = new OutboundMessageService(await getDb(), getRedis());
    const result = await service.queueReply({
      workspaceId: request.workspaceMembership!.workspaceId,
      contact: body.contact,
      text: body.text,
      idempotencyKey,
      ...(nonEmptyString(body.client_ref) ? { clientRef: body.client_ref } : {}),
    });
    response.status(202).json({ message: result.message });
  } catch (error) {
    if (error instanceof OutboundMessageError) {
      response.status(error.statusCode).json({ error: error.message });
      return;
    }
    next(error);
  }
};

messagesRouter.post(
  '/',
  requireAuthentication,
  requireWorkspaceMember,
  requireSameOrigin,
  sendReply,
);
