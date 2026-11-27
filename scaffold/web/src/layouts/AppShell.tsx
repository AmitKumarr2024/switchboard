import type { WorkspaceMembership } from '../types/auth';
import { ConversationInbox } from '../features/inbox/ConversationInbox';

interface AppShellProps {
  user: { sub: string };
  workspaces: WorkspaceMembership[];
  activeWorkspace: WorkspaceMembership;
  onWorkspaceChange: (workspaceId: string) => void;
  logoutError: string | null;
  loggingOut: boolean;
  onLogout: () => void;
}

function formatRole(role: WorkspaceMembership['role']): string {
  return role === 'admin' ? 'Admin' : 'Agent';
}

export function AppShell({
  user,
  workspaces,
  activeWorkspace,
  onWorkspaceChange,
  logoutError,
  loggingOut,
  onLogout,
}: AppShellProps) {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand-lockup brand-lockup--sidebar" href="/" aria-label="Switchboard home">
          <span className="brand-mark" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <span>Switchboard</span>
        </a>

        <div className="workspace-picker">
          <label htmlFor="active-workspace">WORKSPACE</label>
          <select
            id="active-workspace"
            value={activeWorkspace.id}
            onChange={(event) => onWorkspaceChange(event.currentTarget.value)}
            aria-label="Select active workspace"
          >
            {workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.id}
              </option>
            ))}
          </select>
          <span className="workspace-role">{formatRole(activeWorkspace.role)} access</span>
        </div>

        <nav className="primary-nav" aria-label="Workspace navigation">
          <p className="nav-heading">WORKSPACE</p>
          <button className="nav-item nav-item--active" type="button" aria-current="page">
            <span className="nav-icon" aria-hidden="true">▤</span>
            Inbox
          </button>
        </nav>

        <div className="sidebar-bottom">
          {logoutError && <p className="sidebar-error" role="alert">{logoutError}</p>}
          <div className="user-card">
            <span className="user-avatar" aria-hidden="true">
              {user.sub.slice(0, 1).toUpperCase()}
            </span>
            <span className="user-details">
              <span className="user-id">{user.sub}</span>
              <span className="user-role">{formatRole(activeWorkspace.role)}</span>
            </span>
            <button
              className="logout-button"
              type="button"
              disabled={loggingOut}
              onClick={onLogout}
              aria-label={loggingOut ? 'Signing out' : 'Sign out'}
              title="Sign out"
            >
              {loggingOut ? '…' : '↗'}
            </button>
          </div>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div>
            <p className="breadcrumb">Workspace / {activeWorkspace.id}</p>
            <h1>Inbox</h1>
          </div>
          <div className="connection-status">
            <span aria-hidden="true" />
            Session active
          </div>
        </header>

        <section className="content-area" aria-label="Conversation inbox">
          <ConversationInbox workspaceId={activeWorkspace.id} />
          <footer className="content-footer">
            <span>Switchboard</span>
            <span>Showing conversations from {activeWorkspace.id}</span>
          </footer>
        </section>
      </main>
    </div>
  );
}
