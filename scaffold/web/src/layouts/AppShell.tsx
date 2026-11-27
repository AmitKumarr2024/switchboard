import { useEffect, useRef, useState } from 'react';
import type { WorkspaceMembership } from '../types/auth';
import { ConversationInbox } from '../features/inbox/ConversationInbox';
import { RealtimeBridge } from '../features/realtime/RealtimeBridge';
import { NotificationRegion } from '../components/NotificationRegion';
import { useAppSelector } from '../store/hooks';
import { selectRealtimeConnectionStatus } from '../store/selectors';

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

function connectionLabel(status: ReturnType<typeof selectRealtimeConnectionStatus>): string {
  if (status === 'connected') return 'Live updates connected';
  if (status === 'connecting') return 'Connecting live updates';
  if (status === 'reconnecting') return 'Reconnecting live updates';
  return 'Live updates disconnected';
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
  const [navigationOpen, setNavigationOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const realtimeStatus = useAppSelector((state) => (
    selectRealtimeConnectionStatus(state, activeWorkspace.id)
  ));

  useEffect(() => {
    if (!navigationOpen) return;
    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNavigationOpen(false);
        window.requestAnimationFrame(() => menuButtonRef.current?.focus());
        return;
      }
      if (event.key === 'Tab') {
        const focusable = sidebarRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), select:not(:disabled)',
        );
        if (!focusable?.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [navigationOpen]);

  const closeNavigation = () => {
    setNavigationOpen(false);
    window.requestAnimationFrame(() => menuButtonRef.current?.focus());
  };

  return (
    <div className="app-shell">
      {navigationOpen && (
        <button
          className="sidebar-backdrop"
          type="button"
          aria-label="Close navigation"
          onClick={closeNavigation}
        />
      )}
      <aside
        className={`sidebar${navigationOpen ? ' sidebar--mobile-open' : ''}`}
        ref={sidebarRef}
        id="app-sidebar"
        aria-label="Primary sidebar"
        role={navigationOpen ? 'dialog' : undefined}
        aria-modal={navigationOpen ? 'true' : undefined}
      >
        <button
          className="sidebar-close"
          ref={closeButtonRef}
          type="button"
          onClick={closeNavigation}
        >
          Close menu
        </button>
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
            onChange={(event) => {
              onWorkspaceChange(event.currentTarget.value);
              closeNavigation();
            }}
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
          <button
            className="nav-item nav-item--active"
            type="button"
            aria-current="page"
            onClick={closeNavigation}
          >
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
          <button
            className="mobile-menu-trigger"
            ref={menuButtonRef}
            type="button"
            aria-expanded={navigationOpen}
            aria-controls="app-sidebar"
            onClick={() => setNavigationOpen(true)}
          >
            <span aria-hidden="true">☰</span>
            <span className="visually-hidden">Open navigation</span>
          </button>
          <div className="topbar-title">
            <p className="breadcrumb">Workspace / {activeWorkspace.id}</p>
            <h1>Inbox</h1>
          </div>
          <div className={`connection-status connection-status--${realtimeStatus}`} aria-live="polite">
            <span aria-hidden="true" />
            {connectionLabel(realtimeStatus)}
          </div>
        </header>

        <section className="content-area" aria-label="Conversation inbox">
          <ConversationInbox workspaceId={activeWorkspace.id} userSub={user.sub} />
          <footer className="content-footer">
            <span>Switchboard</span>
            <span>Showing conversations from {activeWorkspace.id}</span>
          </footer>
        </section>
      </main>
      <RealtimeBridge workspaceId={activeWorkspace.id} />
      <NotificationRegion />
    </div>
  );
}
