import type { RootState } from './store';

export const selectAuthStatus = (state: RootState) => state.auth.status;
export const selectAuthenticatedUser = (state: RootState) => state.auth.user;
export const selectAuthError = (state: RootState) => state.auth.error;
export const selectAuthActionError = (state: RootState) => state.auth.actionError;
export const selectWorkspaceMemberships = (state: RootState) => state.workspace.memberships;
export const selectActiveWorkspace = (state: RootState) => (
  state.workspace.memberships.find(
    ({ id }) => id === state.workspace.activeWorkspaceId,
  ) ?? null
);
export const selectSelectedConversationId = (state: RootState) => (
  state.conversationUi.selectedConversationId
);
export const selectRealtimeConnectionStatus = (state: RootState, workspaceId: string) => (
  state.realtime.workspaces[workspaceId]?.status ?? 'disconnected'
);
export const selectRealtimeLastSequence = (state: RootState, workspaceId: string) => (
  state.realtime.workspaces[workspaceId]?.lastSequence ?? 0
);
