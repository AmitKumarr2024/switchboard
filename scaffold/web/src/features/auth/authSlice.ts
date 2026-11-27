import { createSlice } from '@reduxjs/toolkit';
import { authApi } from './authApi';
import { conversationApi } from '../inbox/conversationApi';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'error';

export interface AuthenticatedUser {
  sub: string;
}

interface AuthState {
  status: AuthStatus;
  user: AuthenticatedUser | null;
  error: string | null;
  actionError: string | null;
}

const initialState: AuthState = {
  status: 'loading',
  user: null,
  error: null,
  actionError: null,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function statusFromPayload(payload: unknown): number | undefined {
  if (isRecord(payload) && typeof payload.status === 'number') return payload.status;
  return undefined;
}

function messageFromPayload(payload: unknown, fallback?: string): string {
  if (isRecord(payload)) {
    if (isRecord(payload.data) && typeof payload.data.error === 'string') {
      return payload.data.error;
    }
    if (typeof payload.error === 'string') return payload.error;
  }
  return fallback ?? 'The authentication service is unavailable.';
}

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {},
  extraReducers(builder) {
    builder
      .addMatcher(authApi.endpoints.getCurrentUser.matchPending, (state) => {
        state.status = 'loading';
        state.user = null;
        state.error = null;
        state.actionError = null;
      })
      .addMatcher(authApi.endpoints.getCurrentUser.matchFulfilled, (state, action) => {
        state.status = 'authenticated';
        state.user = { sub: action.payload.sub };
        state.error = null;
        state.actionError = null;
      })
      .addMatcher(authApi.endpoints.getCurrentUser.matchRejected, (state, action) => {
        const status = statusFromPayload(action.payload);
        state.user = null;
        state.actionError = null;
        if (status === 401) {
          state.status = 'unauthenticated';
          state.error = null;
        } else {
          state.status = 'error';
          state.error = messageFromPayload(action.payload, action.error.message);
        }
      })
      .addMatcher(conversationApi.endpoints.getConversations.matchRejected, (state, action) => {
        if (statusFromPayload(action.payload) !== 401) return;
        state.status = 'unauthenticated';
        state.user = null;
        state.error = null;
      })
      .addMatcher(authApi.endpoints.logout.matchPending, (state) => {
        state.actionError = null;
      })
      .addMatcher(authApi.endpoints.logout.matchFulfilled, (state) => {
        state.status = 'unauthenticated';
        state.user = null;
        state.error = null;
        state.actionError = null;
      })
      .addMatcher(authApi.endpoints.logout.matchRejected, (state, action) => {
        state.actionError = messageFromPayload(action.payload, action.error.message);
      });
  },
});

export const authReducer = authSlice.reducer;
