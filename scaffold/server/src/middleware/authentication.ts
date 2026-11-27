import type { RequestHandler } from 'express';
import { config } from '../config.js';
import { getAuthServices } from '../services/auth-services.js';

export const requireAuthentication: RequestHandler = async (request, response, next) => {
  try {
    const { sessions } = await getAuthServices();
    const sessionId = request.cookies?.[config.session.cookieName];
    const session = await sessions.get(sessionId);
    if (!sessionId || !session) {
      response.status(401).json({ error: 'Authentication required.' });
      return;
    }

    request.authSession = { ...session, sessionId };
    next();
  } catch (error) {
    next(error);
  }
};
