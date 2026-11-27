import { timingSafeEqual } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { config } from '../../config.js';
import { getDb } from '../../db.js';
import { getRedis } from '../../redis.js';
import { GraderService } from '../../services/grader.service.js';
import { OutboundMessageError } from '../../services/outbound-message.service.js';

export const graderRouter = Router();

function hasValidGraderToken(token: string | undefined): boolean {
  if (!token) return false;
  const expected = Buffer.from(config.graderToken, 'utf8');
  const supplied = Buffer.from(token, 'utf8');
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const requireGraderToken: RequestHandler = (request, response, next) => {
  if (!hasValidGraderToken(request.get('x-grader-token'))) {
    response.status(401).json({ error: 'Unauthorized.' });
    return;
  }
  next();
};

const reset: RequestHandler = async (_request, response, next) => {
  try {
    await new GraderService(await getDb(), getRedis()).reset();
    response.status(200).json({ ok: true });
  } catch (error) {
    next(error);
  }
};

const snapshot: RequestHandler = async (_request, response, next) => {
  try {
    const result = await new GraderService(await getDb(), getRedis()).snapshot();
    response.setHeader('Cache-Control', 'no-store');
    response.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

const reply: RequestHandler = async (request, response, next) => {
  try {
    if (!isRecord(request.body)) {
      response.status(400).json({ error: 'Reply body is invalid.' });
      return;
    }
    const { workspace, contact, text, client_ref: clientRef } = request.body;
    if (
      typeof workspace !== 'string' || !workspace
      || typeof contact !== 'string' || !contact
      || typeof text !== 'string' || !text
      || typeof clientRef !== 'string' || !clientRef
    ) {
      response.status(400).json({ error: 'Workspace, contact, text, and client_ref are required.' });
      return;
    }

    const result = await new GraderService(await getDb(), getRedis()).reply({
      workspace,
      contact,
      text,
      client_ref: clientRef,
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

const claim: RequestHandler = async (request, response, next) => {
  try {
    if (!isRecord(request.body)) {
      response.status(400).json({ error: 'Claim body is invalid.' });
      return;
    }
    const { workspace, contact, agent } = request.body;
    if (
      typeof workspace !== 'string' || !workspace
      || typeof contact !== 'string' || !contact
      || typeof agent !== 'string' || !agent
    ) {
      response.status(400).json({ error: 'Workspace, contact, and agent are required.' });
      return;
    }

    const result = await new GraderService(await getDb(), getRedis()).claim({
      workspace,
      contact,
      agent,
    });
    if (!result) {
      response.status(404).json({ error: 'Workspace not found.' });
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

graderRouter.use(requireGraderToken);
graderRouter.post('/reset', reset);
graderRouter.get('/snapshot', snapshot);
graderRouter.post('/reply', reply);
graderRouter.post('/claim', claim);
