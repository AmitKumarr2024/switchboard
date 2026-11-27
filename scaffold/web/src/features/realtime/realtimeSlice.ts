import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { authApi } from '../auth/authApi';

export type RealtimeConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected';

interface WorkspaceRealtimeState {
  status: RealtimeConnectionStatus;
  lastSequence: number;
}

interface RealtimeState {
  subject: string | null;
  workspaces: Record<string, WorkspaceRealtimeState>;
}

const initialState: RealtimeState = { subject: null, workspaces: {} };

function isUnauthorized(payload: unknown): boolean {
  return payload !== null
    && typeof payload === 'object'
    && 'status' in payload
    && payload.status === 401;
}

const realtimeSlice = createSlice({
  name: 'realtime',
  initialState,
  reducers: {
    connectionStatusChanged(
      state,
      action: PayloadAction<{ workspaceId: string; status: RealtimeConnectionStatus }>,
    ) {
      const current = state.workspaces[action.payload.workspaceId];
      state.workspaces[action.payload.workspaceId] = {
        status: action.payload.status,
        lastSequence: current?.lastSequence ?? 0,
      };
    },
    sequenceAdvanced(state, action: PayloadAction<{ workspaceId: string; sequence: number }>) {
      const current = state.workspaces[action.payload.workspaceId];
      if (!current) {
        state.workspaces[action.payload.workspaceId] = {
          status: 'connected',
          lastSequence: action.payload.sequence,
        };
        return;
      }
      if (action.payload.sequence > current.lastSequence) {
        current.lastSequence = action.payload.sequence;
      }
    },
  },
  extraReducers(builder) {
    builder
      .addMatcher(authApi.endpoints.getCurrentUser.matchFulfilled, (state, action) => {
        if (state.subject && state.subject !== action.payload.sub) {
          state.workspaces = {};
        }
        state.subject = action.payload.sub;
      })
      .addMatcher(authApi.endpoints.logout.matchFulfilled, (state) => {
        state.subject = null;
        state.workspaces = {};
      })
      .addMatcher(authApi.endpoints.getCurrentUser.matchRejected, (state, action) => {
        if (isUnauthorized(action.payload)) {
          state.subject = null;
          state.workspaces = {};
        }
      });
  },
});

export const { connectionStatusChanged, sequenceAdvanced } = realtimeSlice.actions;
export const realtimeReducer = realtimeSlice.reducer;
