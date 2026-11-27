import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { authApi } from '../auth/authApi';
import { conversationApi } from './conversationApi';
import { workspaceSelected } from '../workspaces/workspaceSlice';

interface ConversationUiState {
  selectedConversationId: string | null;
}

const initialState: ConversationUiState = {
  selectedConversationId: null,
};

const conversationSlice = createSlice({
  name: 'conversationUi',
  initialState,
  reducers: {
    conversationSelected(state, action: PayloadAction<string>) {
      state.selectedConversationId = action.payload;
    },
    selectionCleared(state) {
      state.selectedConversationId = null;
    },
  },
  extraReducers(builder) {
    builder
      .addCase(workspaceSelected, (state) => {
        state.selectedConversationId = null;
      })
      .addMatcher(authApi.endpoints.getCurrentUser.matchRejected, (state) => {
        state.selectedConversationId = null;
      })
      .addMatcher(conversationApi.endpoints.getConversations.matchRejected, (state, action) => {
        const payload = action.payload;
        if (
          typeof payload === 'object'
          && payload !== null
          && 'status' in payload
          && payload.status === 401
        ) {
          state.selectedConversationId = null;
        }
      })
      .addMatcher(authApi.endpoints.logout.matchFulfilled, (state) => {
        state.selectedConversationId = null;
      });
  },
});

export const { conversationSelected, selectionCleared } = conversationSlice.actions;
export const conversationUiReducer = conversationSlice.reducer;
