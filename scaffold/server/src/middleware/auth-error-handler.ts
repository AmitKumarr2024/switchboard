import type { ErrorRequestHandler, Request } from 'express';
import { config } from '../config.js';
import { AuthFlowError } from '../services/auth.errors.js';

function diagnosticMessage(error: unknown, request: Request): string {
  let message = error instanceof Error ? error.message : 'Non-error rejection.';
  const cookieHeader = request.get('cookie') ?? '';
  const cookieValues = cookieHeader
    .split(';')
    .map((part) => part.slice(part.indexOf('=') + 1).trim())
    .filter(Boolean);
  const queryValues = Object.values(request.query)
    .filter((value): value is string => typeof value === 'string');
  const sensitiveValues = [
    config.oidc.clientSecret,
    config.mongoUrl,
    config.redisUrl,
    config.graderToken,
    config.pigeon.webhookSecret,
    ...Object.values(config.pigeon.apiKeys),
    config.paybox.secretKey,
    config.paybox.webhookSecret,
    request.get('authorization') ?? '',
    cookieHeader,
    ...cookieValues,
    ...queryValues,
  ].filter((value) => value.length > 0);

  for (const value of sensitiveValues) {
    message = message.replaceAll(value, '[REDACTED]');
  }

  return message
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[REDACTED_TOKEN]')
    .replace(
      /((?:client[_ -]?secret|access[_ -]?token|id[_ -]?token|refresh[_ -]?token|session[_ -]?id|cookie|authorization[_ -]?code|code|state)\s*[:=]\s*)[^\s,;]+/gi,
      '$1[REDACTED]',
    );
}

export const authErrorHandler: ErrorRequestHandler = (error, request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  const errorName = error instanceof Error ? error.name : 'NonErrorFailure';
  const statusCode = error instanceof AuthFlowError ? error.statusCode : undefined;
  console.error('Authentication request failed.', {
    errorName,
    ...(statusCode ? { statusCode } : {}),
    message: diagnosticMessage(error, request),
  });

  if (error instanceof AuthFlowError) {
    response.status(error.statusCode).json({ error: error.publicMessage });
    return;
  }

  response.status(503).json({ error: 'Authentication service is temporarily unavailable.' });
};
