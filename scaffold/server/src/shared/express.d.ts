import type { AuthenticatedSession } from './auth.types.js';
import type { WorkspaceMembership } from '../modules/workspaces/workspace.types.js';

declare global {
  namespace Express {
    interface Request {
      cookies: Record<string, string>;
      authSession?: AuthenticatedSession;
      workspaceMembership?: WorkspaceMembership;
    }
  }
}

export {};
