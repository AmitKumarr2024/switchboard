interface LoginPageProps {
  onLogin: () => void;
}

export function LoginPage({ onLogin }: LoginPageProps) {
  return (
    <main className="login-screen">
      <section className="login-card">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <span>Switchboard</span>
        </div>
        <div className="login-copy">
          <p className="eyebrow">TEAM SUPPORT, IN ONE PLACE</p>
          <h1>A calmer way to handle every conversation.</h1>
          <p>
            Sign in with your work account to open your team workspace.
          </p>
        </div>
        <button className="button button--primary button--wide" type="button" onClick={onLogin}>
          Continue to sign in
          <span aria-hidden="true">→</span>
        </button>
        <p className="login-footnote">Secure sign-in powered by your organization.</p>
      </section>
      <p className="screen-caption">A shared inbox for thoughtful support teams.</p>
    </main>
  );
}
