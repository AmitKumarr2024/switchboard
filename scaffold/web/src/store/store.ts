import { configureStore } from '@reduxjs/toolkit';
import { authReducer } from '../features/auth/authSlice';
import { conversationUiReducer } from '../features/inbox/conversationSlice';
import { realtimeReducer } from '../features/realtime/realtimeSlice';
import { uiReducer } from '../features/ui/uiSlice';
import { workspaceReducer } from '../features/workspaces/workspaceSlice';
import { baseApi } from '../services/baseApi';

export const store = configureStore({
  reducer: {
    auth: authReducer,
    workspace: workspaceReducer,
    conversationUi: conversationUiReducer,
    realtime: realtimeReducer,
    ui: uiReducer,
    [baseApi.reducerPath]: baseApi.reducer,
  },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(baseApi.middleware),
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
