import type { RequestHandler } from 'express';
import { config } from '../config.js';

function requestOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

export const requireSameOrigin: RequestHandler = (request, response, next) => {
  const expectedOrigin = requestOrigin(config.webOrigin);
  const suppliedOrigin = requestOrigin(request.get('origin'))
    ?? requestOrigin(request.get('referer'));

  if (!expectedOrigin || suppliedOrigin !== expectedOrigin) {
    response.status(403).json({ error: 'Request origin is not allowed.' });
    return;
  }
  next();
};
