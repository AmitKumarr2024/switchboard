import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { authApi } from '../auth/authApi';
import { conversationApi } from '../inbox/conversationApi';
import type { WorkspaceMembership } from '../../types/auth';

interface WorkspaceState {
  subject: string | null;
  memberships: WorkspaceMembership[];
  activeWorkspaceId: string | null;
}

const initialState: WorkspaceState = {
  subject: null,
  memberships: [],
  activeWorkspaceId: null,
};

const workspaceSlice = createSlice({
  name: 'workspace',
  initialState,
  reducers: {
    workspaceSelected(state, action: PayloadAction<string>) {
      if (state.memberships.some(({ id }) => id === action.payload)) {
        state.activeWorkspaceId = action.payload;
      }
    },
  },
  extraReducers(builder) {
    builder
      .addMatcher(authApi.endpoints.getCurrentUser.matchFulfilled, (state, action) => {
        const sameSubject = state.subject === action.payload.sub;
        const retainedWorkspace = sameSubject
          ? state.memberships.find(({ id }) => id === state.activeWorkspaceId
            && action.payload.workspaces.some((workspace) => workspace.id === id))
          : undefined;
        state.subject = action.payload.sub;
        state.memberships = action.payload.workspaces;
        state.activeWorkspaceId = retainedWorkspace?.id
          ?? action.payload.workspaces[0]?.id
          ?? null;
      })
      .addMatcher(authApi.endpoints.getCurrentUser.matchRejected, (state) => {
        state.subject = null;
        state.memberships = [];
        state.activeWorkspaceId = null;
      })
      .addMatcher(conversationApi.endpoints.getConversations.matchRejected, (state, action) => {
        const payload = action.payload;
        if (
          typeof payload === 'object'
          && payload !== null
          && 'status' in payload
          && payload.status === 401
        ) {
          state.subject = null;
          state.memberships = [];
          state.activeWorkspaceId = null;
        }
      })
      .addMatcher(authApi.endpoints.logout.matchFulfilled, (state) => {
        state.subject = null;
        state.memberships = [];
        state.activeWorkspaceId = null;
      });
  },
});

export const { workspaceSelected } = workspaceSlice.actions;
export const workspaceReducer = workspaceSlice.reducer;
