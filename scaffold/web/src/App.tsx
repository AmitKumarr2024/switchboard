import { useGetCurrentUserQuery, useLogoutMutation } from './features/auth/authApi';
import { workspaceSelected } from './features/workspaces/workspaceSlice';
import {
  selectActiveWorkspace,
  selectAuthActionError,
  selectAuthError,
  selectAuthStatus,
  selectAuthenticatedUser,
  selectWorkspaceMemberships,
} from './store/selectors';
import { useAppDispatch, useAppSelector } from './store/hooks';
import { baseApi } from './services/baseApi';
import { AppShell } from './layouts/AppShell';
import { LoginPage } from './pages/LoginPage';
import { NoWorkspacePage } from './pages/NoWorkspacePage';
import { SessionState } from './components/SessionState';

function Application() {
  const dispatch = useAppDispatch();
  const { refetch } = useGetCurrentUserQuery();
  const [logout, { isLoading: loggingOut }] = useLogoutMutation();
  const status = useAppSelector(selectAuthStatus);
  const user = useAppSelector(selectAuthenticatedUser);
  const authError = useAppSelector(selectAuthError);
  const actionError = useAppSelector(selectAuthActionError);
  const workspaces = useAppSelector(selectWorkspaceMemberships);
  const activeWorkspace = useAppSelector(selectActiveWorkspace);

  const handleLogout = async () => {
    const result = await logout();
    if ('data' in result) dispatch(baseApi.util.resetApiState());
  };

  const beginLogin = () => window.location.assign('/auth/login');

  if (status === 'loading') {
    return <SessionState kind="loading" title="Checking your session" />;
  }

  if (status === 'error') {
    return (
      <SessionState
        kind="error"
        title="We couldn't restore your session"
        description={authError ?? 'The authentication service is unavailable.'}
        actionLabel="Try again"
        onAction={() => void refetch()}
        secondaryLabel="Sign in"
        onSecondaryAction={beginLogin}
      />
    );
  }

  if (status === 'unauthenticated' || !user) {
    return <LoginPage onLogin={beginLogin} />;
  }

  if (!activeWorkspace) {
    return (
      <NoWorkspacePage
        user={user}
        error={actionError}
        loggingOut={loggingOut}
        onLogout={() => void handleLogout()}
      />
    );
  }

  return (
    <AppShell
      user={user}
      workspaces={workspaces}
      activeWorkspace={activeWorkspace}
      onWorkspaceChange={(workspaceId) => dispatch(workspaceSelected(workspaceId))}
      logoutError={actionError}
      loggingOut={loggingOut}
      onLogout={() => void handleLogout()}
    />
  );
}

export function App() {
  return <Application />;
}
