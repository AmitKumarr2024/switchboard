import { Router, type RequestHandler } from 'express';
import { config } from '../../../config.js';
import { getDb } from '../../../db.js';
import { getRedis } from '../../../redis.js';
import type { RequestWithRawBody } from '../../../shared/http.js';
import {
  PigeonWebhookRequestError,
  PigeonWebhookService,
  verifyAndParsePigeonWebhook,
} from './pigeon-webhook.service.js';

export const pigeonWebhookRouter = Router();

const receivePigeonWebhook: RequestHandler = async (request, response) => {
  try {
    const event = verifyAndParsePigeonWebhook({
      rawBody: (request as RequestWithRawBody).rawBody,
      signatureHeader: request.get('x-pigeon-signature'),
      eventIdHeader: request.get('x-pigeon-event-id'),
      secret: config.pigeon.webhookSecret,
    });
    const service = new PigeonWebhookService(await getDb(), getRedis());
    await service.process(event);
    response.sendStatus(204);
  } catch (error) {
    if (error instanceof PigeonWebhookRequestError) {
      response.status(error.status).json({ error: error.message });
      return;
    }

    console.error('Pigeon webhook processing failed.', {
      errorName: error instanceof Error ? error.name : 'NonErrorFailure',
    });
    response.status(503).json({ error: 'Webhook processing failed.' });
  }
};

pigeonWebhookRouter.post('/', receivePigeonWebhook);
