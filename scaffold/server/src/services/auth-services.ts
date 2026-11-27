import { getDb } from '../db.js';
import { getRedis } from '../redis.js';
import { config } from '../config.js';
import { WorkspaceRepository } from '../modules/workspaces/workspace.repository.js';
import { OidcService } from './oidc.service.js';
import { SessionService } from './session.service.js';

export interface AuthServices {
  oidc: OidcService;
  sessions: SessionService;
  workspaces: WorkspaceRepository;
}

let authServicesPromise: Promise<AuthServices> | undefined;

export async function getAuthServices(): Promise<AuthServices> {
  if (!authServicesPromise) {
    authServicesPromise = getDb().then((database) => {
      const redis = getRedis();
      const sessions = new SessionService(redis, config.session.ttlSeconds);
      const workspaces = new WorkspaceRepository(database);
      const oidc = new OidcService(
        redis,
        sessions,
        workspaces,
        config.oidc,
        config.pigeon.apiKeys,
        config.session.oidcTransactionTtlSeconds,
      );
      return { oidc, sessions, workspaces };
    });
  }

  const initialization = authServicesPromise;
  try {
    return await initialization;
  } catch (error) {
    if (authServicesPromise === initialization) authServicesPromise = undefined;
    throw error;
  }
}
