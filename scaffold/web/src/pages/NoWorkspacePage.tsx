interface NoWorkspacePageProps {
  user: { sub: string };
  error: string | null;
  loggingOut: boolean;
  onLogout: () => void;
}

export function NoWorkspacePage({
  user,
  error,
  loggingOut,
  onLogout,
}: NoWorkspacePageProps) {
  return (
    <main className="state-screen">
      <section className="state-card">
        <div className="state-mark state-mark--neutral" aria-hidden="true">S</div>
        <p className="eyebrow">ACCOUNT READY</p>
        <h1>No workspace access yet</h1>
        <p className="state-description">
          Signed in as <strong>{user.sub}</strong>, but this account is not a member
          of a Switchboard workspace. Ask a workspace administrator for access.
        </p>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <button
          className="button button--quiet"
          type="button"
          disabled={loggingOut}
          onClick={onLogout}
        >
          {loggingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </section>
    </main>
  );
}
