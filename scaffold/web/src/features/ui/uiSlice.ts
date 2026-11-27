import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { authApi } from '../auth/authApi';

export interface AppNotification {
  id: string;
  message: string;
  kind: 'success' | 'error';
}

interface UiState {
  notifications: AppNotification[];
}

const initialState: UiState = { notifications: [] };

const uiSlice = createSlice({
  name: 'ui',
  initialState,
  reducers: {
    notificationAdded(state, action: PayloadAction<AppNotification>) {
      state.notifications.push(action.payload);
    },
    notificationDismissed(state, action: PayloadAction<string>) {
      state.notifications = state.notifications.filter(({ id }) => id !== action.payload);
    },
  },
  extraReducers(builder) {
    builder.addMatcher(authApi.endpoints.logout.matchFulfilled, (state) => {
      state.notifications = [];
    });
  },
});

export const { notificationAdded, notificationDismissed } = uiSlice.actions;
export const uiReducer = uiSlice.reducer;
