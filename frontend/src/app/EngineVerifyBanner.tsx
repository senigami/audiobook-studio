import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AlertTriangle, Loader2, ShieldCheck, X } from 'lucide-react';
import { api } from '@/api';
import type { TtsEngine } from '@/types';
import { MODEL_LOADING_NOTE, needsVerification, verificationReason, verifyLoadsModel } from '@/utils/engineVerification';

interface EngineVerifyBannerProps {
  engines: TtsEngine[];
  onRefresh: () => void | Promise<unknown>;
}

interface EngineVerifyNoticeProps extends EngineVerifyBannerProps {
  /** Rendered on the Engines page itself: no link back to that page. */
  onEnginesPage?: boolean;
}

interface VerifyResult {
  ok: boolean;
  message: string;
}

/**
 * Non-blocking notice shown when an enabled engine is unverified: either it lost
 * its saved verification (version, requirements or settings changed) or, on a
 * fresh install, it was never verified. Reuses the engine's existing
 * `unverified` status and the same verify action as the Engines page.
 */
export function EngineVerifyBanner({ engines, onRefresh }: EngineVerifyBannerProps) {
  const location = useLocation();
  // The Engines page renders its own notice from its live engine list.
  if (location.pathname.startsWith('/engines')) return null;
  return <EngineVerifyNotice engines={engines} onRefresh={onRefresh} />;
}

/**
 * The notice itself, with no routing of its own, so the Engines page can show
 * it under the same rule and wording as the app-wide banner (#568).
 */
export function EngineVerifyNotice({ engines, onRefresh, onEnginesPage = false }: EngineVerifyNoticeProps) {
  const [dismissed, setDismissed] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [results, setResults] = useState<Record<string, VerifyResult>>({});

  const needing = engines.filter(needsVerification);
  const resultEntries = Object.entries(results);

  if (dismissed) return null;
  if (needing.length === 0 && resultEntries.length === 0) return null;

  const verifyAll = async () => {
    setVerifying(true);
    const next: Record<string, VerifyResult> = {};
    for (const e of needing) {
      try {
        const res = await api.verifyEngine(e.engine_id);
        next[e.engine_id] = res?.ok
          ? { ok: true, message: `${e.display_name} verified.` }
          : { ok: false, message: `Verification failed: ${res?.error || res?.message || 'Unknown error'}` };
      } catch {
        next[e.engine_id] = { ok: false, message: `Verification failed for ${e.display_name}.` };
      }
    }
    setResults(next);
    setVerifying(false);
    await onRefresh();
  };

  return (
    <div
      data-testid="engine-verify-banner"
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 'var(--space-3)',
        padding: 'var(--space-3) var(--space-4)',
        marginBottom: 'var(--space-4)',
        border: '1px solid var(--warning-tint-border)',
        borderRadius: 'var(--radius-panel)',
        background: 'var(--warning-tint-bg)',
        color: 'var(--text-primary)',
        fontSize: 'var(--type-callout)',
      }}
    >
      <AlertTriangle size={18} aria-hidden="true" style={{ color: 'var(--warning-text-strong)', flexShrink: 0, marginTop: 2 }} />
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
        {needing.length > 0 && (
          <>
            <strong>
              {needing.length === 1
                ? `${needing[0].display_name} needs to be verified before it can be used.`
                : `${needing.length} engines need to be verified before they can be used.`}
            </strong>
            <ul style={{ margin: 0, paddingLeft: '1.1rem', color: 'var(--text-secondary)' }}>
              {needing.map((e) => (
                <li key={e.engine_id}>
                  {needing.length > 1 ? `${e.display_name}: ` : ''}
                  {verificationReason(e) || 'It has not been verified yet.'}
                </li>
              ))}
            </ul>
          </>
        )}
        {verifying && needing.some(verifyLoadsModel) && (
          <span role="status" style={{ color: 'var(--text-secondary)' }}>{MODEL_LOADING_NOTE}</span>
        )}
        {resultEntries.length > 0 && (
          <div role="status" style={{ color: 'var(--text-secondary)' }}>
            {resultEntries.map(([id, r]) => (
              <div key={id} style={{ color: r.ok ? 'var(--text-primary)' : 'var(--error)' }}>{r.message}</div>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
          {needing.length > 0 && (
            <button type="button" className="btn-glass" onClick={verifyAll} disabled={verifying}>
              {verifying ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <ShieldCheck size={14} aria-hidden="true" />}
              {' '}{verifying ? 'Verifying…' : 'Verify now'}
            </button>
          )}
          {!onEnginesPage && <Link to="/engines" style={{ color: 'var(--action-primary)' }}>Open the Engines page</Link>}
        </div>
      </div>
      <button
        type="button"
        className="btn-ghost"
        aria-label="Dismiss engine verification notice"
        onClick={() => setDismissed(true)}
        style={{ flexShrink: 0 }}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
