import { Router, type RequestHandler } from 'express';
import { config } from '../../config.js';
import { requireAuthentication } from '../../middleware/authentication.js';
import { authErrorHandler } from '../../middleware/auth-error-handler.js';
import { requireSameOrigin } from '../../middleware/csrf.js';
import { getAuthServices } from '../../services/auth-services.js';
import { AuthFlowError } from '../../services/auth.errors.js';
import { oidcStateCookieName } from '../../services/oidc.service.js';

export const authRouter = Router();
export const authApiRouter = Router();

function queryString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function sessionCookieOptions(path = config.session.cookiePath) {
  return {
    httpOnly: true,
    secure: config.session.cookieSecure,
    sameSite: 'lax' as const,
    path,
    ...(config.session.cookieDomain ? { domain: config.session.cookieDomain } : {}),
  };
}

const startLogin: RequestHandler = async (_request, response, next) => {
  try {
    const { oidc } = await getAuthServices();
    const login = await oidc.startLogin();
    response.cookie(login.stateCookie.name, login.stateCookie.value, {
      ...sessionCookieOptions('/auth/callback'),
      maxAge: config.session.oidcTransactionTtlSeconds * 1_000,
    });
    response.redirect(302, login.authorizationUrl);
  } catch (error) {
    next(error);
  }
};

const finishLogin: RequestHandler = async (request, response, next) => {
  const state = queryString(request.query.state);
  const stateCookieName = state ? oidcStateCookieName(state) : undefined;
  try {
    const code = queryString(request.query.code);
    if (!code || !state || queryString(request.query.error)) {
      throw new AuthFlowError(400, 'Login response is invalid or was not completed.');
    }

    const { oidc } = await getAuthServices();
    const sessionId = await oidc.completeLogin(
      code,
      state,
      stateCookieName ? request.cookies?.[stateCookieName] : undefined,
      request.cookies?.[config.session.cookieName],
    );
    if (stateCookieName) {
      response.clearCookie(stateCookieName, sessionCookieOptions('/auth/callback'));
    }
    response.cookie(config.session.cookieName, sessionId, {
      ...sessionCookieOptions(),
      maxAge: config.session.ttlSeconds * 1_000,
    });
    response.redirect(303, new URL('/', config.webOrigin).toString());
  } catch (error) {
    if (stateCookieName && !response.headersSent) {
      response.clearCookie(stateCookieName, sessionCookieOptions('/auth/callback'));
    }
    next(error);
  }
};

const logout: RequestHandler = async (request, response, next) => {
  response.clearCookie(config.session.cookieName, sessionCookieOptions());
  try {
    const { sessions } = await getAuthServices();
    await sessions.destroy(request.cookies?.[config.session.cookieName]);
    response.sendStatus(204);
  } catch (error) {
    next(error);
  }
};

const currentUser: RequestHandler = async (request, response, next) => {
  try {
    if (!request.authSession) throw new AuthFlowError(401, 'Authentication required.');
    const { oidc } = await getAuthServices();
    response.setHeader('Cache-Control', 'no-store');
    response.status(200).json(await oidc.getCurrentUser(request.authSession.sub));
  } catch (error) {
    next(error);
  }
};

authRouter.get('/login', startLogin);
authRouter.get('/callback', finishLogin);
authRouter.post('/logout', requireSameOrigin, logout);
authRouter.use(authErrorHandler);

authApiRouter.get('/me', requireAuthentication, currentUser);
authApiRouter.use(authErrorHandler);
