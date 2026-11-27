interface SessionStateProps {
  kind: 'loading' | 'error';
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
}

export function SessionState({
  kind,
  title,
  description,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondaryAction,
}: SessionStateProps) {
  return (
    <main className="state-screen">
      <section className="state-card" aria-live="polite">
        <div className={`state-mark state-mark--${kind}`} aria-hidden="true">
          {kind === 'loading' ? <span className="spinner" /> : '!'}
        </div>
        <p className="eyebrow">SWITCHBOARD</p>
        <h1>{title}</h1>
        {description && <p className="state-description">{description}</p>}
        {kind === 'loading' && (
          <p className="state-description">This usually takes just a moment.</p>
        )}
        {actionLabel && onAction && (
          <button className="button button--primary" type="button" onClick={onAction}>
            {actionLabel}
          </button>
        )}
        {secondaryLabel && onSecondaryAction && (
          <button className="button button--quiet" type="button" onClick={onSecondaryAction}>
            {secondaryLabel}
          </button>
        )}
      </section>
    </main>
  );
}
