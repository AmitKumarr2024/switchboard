export type WorkspaceRole = 'admin' | 'agent';

export interface WorkspaceMembership {
  id: string;
  role: WorkspaceRole;
}

export interface CurrentUser {
  sub: string;
  workspaces: WorkspaceMembership[];
}
