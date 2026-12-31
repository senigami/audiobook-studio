import { useStartupOverlay } from '@/hooks/useStartupOverlay';

interface StartupGateProps {
  loading: boolean;
  error: string | null | undefined;
  hasInitialData: boolean;
  startupMessage: string;
  startupDetail?: string;
  onRetry: () => void;
}

/**
 * Startup placeholder (library-shaped skeleton cards) shown while the initial `/api/home` fetch is
 * pending (or retrying after a failure). It covers the shell so no half-loaded
 * screen flashes, but shows the app's shape instead of a spinner card. Renders nothing once loading clears.
 */
export function StartupGate({ loading, error, hasInitialData, startupMessage, startupDetail, onRetry }: StartupGateProps) {
  const showStartupCopy = useStartupOverlay(loading);

  if (!loading) {
    return null;
  }

  const rows = [0, 1, 2];
  return (
    <div
      data-testid="startup-skeleton"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 'var(--z-modal)',
        overflow: 'auto',
        background: 'var(--bg)',
        padding: '2rem 1.5rem',
      }}
    >
      <div style={{ maxWidth: 1080, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 'var(--type-title)', fontWeight: 700, color: 'var(--text-primary)' }}>Library</span>
          {!error && showStartupCopy && (
            <span
              role="status"
              style={{
                padding: '0.25rem 0.75rem',
                borderRadius: 999,
                background: 'var(--surface-alt)',
                color: 'var(--text-secondary)',
                fontSize: 'var(--type-callout)',
                fontWeight: 600,
              }}
            >
              {startupMessage}{startupDetail ? ` · ${startupDetail}` : ''}
            </span>
          )}
        </div>
        {error && (
          <div
            style={{
              padding: '1rem 1.25rem',
              borderRadius: 12,
              border: '1px solid var(--border)',
              background: 'var(--surface)',
              color: 'var(--text-primary)',
              fontWeight: 700,
            }}
          >
          <div
            role="alert"
            aria-live="assertive"
            style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', flexWrap: 'wrap', minWidth: 0 }}
          >
            <div
              data-testid="startup-error-indicator"
              style={{
                width: 18,
                height: 18,
                borderRadius: '50%',
                border: '2px solid var(--danger, #d64545)',
                flexShrink: 0,
              }}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem', minWidth: 0 }}>
              <span>Couldn't reach Audiobook Studio</span>
              <span style={{ fontSize: 'var(--type-caption)', fontWeight: 600, color: 'var(--text-muted)' }}>
                {/* The 1s startup poll only retries automatically before the first
                    successful load (!hasInitialData) - a later refetch failure (e.g. after
                    a job-complete event) does not re-arm it, so that copy is omitted then.
                    Note: the em dash/ellipsis below must stay inside a JS string literal
                    (not bare JSX text) for the \uXXXX escapes to actually decode - see F15's
                    original bug where a bare-JSX-text escape rendered literally. */}
                {error}{!hasInitialData ? ' — retrying automatically…' : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={onRetry}
              data-testid="startup-retry-button"
              style={{
                marginLeft: '0.5rem',
                padding: '0.4rem 0.75rem',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                background: 'var(--surface-hover, transparent)',
                color: 'var(--text-primary)',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Retry now
            </button>
          </div>
          </div>
        )}
        <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: '0.625rem' }}>
          {rows.map(i => (
            <div
              key={i}
              data-testid="startup-skeleton-row"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.875rem',
                padding: '0.875rem 1rem',
                borderRadius: 12,
                border: '1px solid var(--hairline)',
                background: 'var(--surface)',
              }}
            >
              <div style={{ width: 44, height: 44, borderRadius: 8, background: 'var(--surface-alt)', flexShrink: 0 }} />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div style={{ height: 12, width: `${60 - i * 10}%`, borderRadius: 6, background: 'var(--surface-alt)' }} />
                <div style={{ height: 10, width: `${38 - i * 6}%`, borderRadius: 5, background: 'var(--surface-alt)' }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
