import type { ErrorRequestHandler } from 'express';
import { AuthFlowError } from '../services/auth.errors.js';

export const authErrorHandler: ErrorRequestHandler = (error, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  if (error instanceof AuthFlowError) {
    response.status(error.statusCode).json({ error: error.publicMessage });
    return;
  }

  response.status(503).json({ error: 'Authentication service is temporarily unavailable.' });
};
