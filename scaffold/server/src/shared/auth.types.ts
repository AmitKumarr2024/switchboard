import type { WorkspaceRole } from '../modules/workspaces/workspace.types.js';

export interface AuthSession {
  sub: string;
  createdAt: number;
}

export interface AuthenticatedSession extends AuthSession {
  sessionId: string;
}

export interface WorkspaceClaim {
  id: string;
  role: WorkspaceRole;
}

export interface CurrentUser {
  sub: string;
  workspaces: WorkspaceClaim[];
}
