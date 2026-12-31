import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { CircleAlert } from 'lucide-react';
import { api } from '@/api';
import type { ScriptSpan } from '@/types';
import { emitToast } from '@/utils/toast';
import { isSpokenLine } from '@/pages/ChapterEditor/audiobookRendering';
import { dominantCode, explainFailure } from './failureRecovery';

interface FailedLinesBannerProps {
  chapterId: string;
  /** Why each line failed, as far as this chapter's renders have said. */
  reasons?: Record<string, string | undefined>;
  /** Changes when a render or the chapter's lines change, so the lines are read again. */
  refreshKey?: string;
  /** A render of this chapter is queued or running, so a retry would queue its lines twice. */
  renderActive?: boolean;
  /** Opens the mode where a line's voice is assigned. */
  onSwitchVoice?: () => void;
  /** Opens the engines page, where the engine's settings live. */
  onOpenEngineSettings?: () => void;
  /** Says whether the bar is on screen, so its next step can be the only filled button. */
  onShownChange?: (shown: boolean) => void;
}

function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString()} ${count === 1 ? one : many}`;
}

/** The server's own words for a refusal; null when it never answered or said nothing. */
function serverReason(error: unknown): string | null {
  const { status, message } = (error ?? {}) as { status?: number; message?: string };
  const placeholders = ['Request failed', 'Unexpected response from the server', '[object Object]'];
  return status && message && !placeholders.some((text) => message.includes(text)) ? message : null;
}

/**
 * Shown above the status bar while the chapter has failed lines, however long
 * ago they failed: says how many and why in plain words, then offers one-click
 * next steps (retry only those lines, open the engine's settings, switch voice).
 */
export const FailedLinesBanner: React.FC<FailedLinesBannerProps> = ({
  chapterId, reasons = {}, refreshKey = '', renderActive = false, onSwitchVoice, onOpenEngineSettings, onShownChange,
}) => {
  const [spans, setSpans] = useState<ScriptSpan[]>([]);
  const readChapterRef = useRef<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    // Line updates come in bursts; rereads wait them out, as the editor's own loader does.
    const delay = readChapterRef.current === chapterId ? 300 : 0;
    const timer = setTimeout(() => {
      readChapterRef.current = chapterId;
      void api.fetchScriptView(chapterId)
        .then((view) => { if (!cancelled) setSpans(view.spans ?? []); })
        // A failed read keeps what is on screen rather than hiding real failures.
        .catch((error) => console.error('Failed to read the chapter lines', error));
    }, delay);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [chapterId, refreshKey]);
  // The refresh key when Retry was accepted: the new job changes it.
  const [sentAt, setSentAt] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [showLines, setShowLines] = useState(false);
  const listId = useId();

  // Numbered the way Listen numbers its lines ("Line N"): spoken lines only,
  // in reading order. Stage directions and other unspoken spans have no audio
  // and no number, so order_index + 1 would drift past the first of them.
  const spoken = useMemo(() => spans.filter(isSpokenLine), [spans]);
  // The same failed lines the Queue page counts under Needs attention.
  const failedRows = useMemo(() => spoken.flatMap((span, index) => (span.status === 'failed'
    ? [{ id: span.id, line: index + 1, reason: explainFailure(reasons[span.id]).reason }]
    : [])), [spoken, reasons]);
  const failedLineIds = useMemo(() => failedRows.map((row) => row.id), [failedRows]);
  const totalLines = spoken.length;

  const revealLine = useCallback((id: string) => {
    const el = document.querySelector<HTMLElement>(`[data-span-id="${CSS.escape(id)}"]`);
    el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    el?.focus?.();
  }, []);

  const code = useMemo(() => dominantCode(failedLineIds.map((id) => reasons[id])), [failedLineIds, reasons]);
  const { reason, step } = explainFailure(code);

  const handleRetry = useCallback(() => {
    setRetrying(true);
    api.generateSegments(failedLineIds)
      .then(() => setSentAt(refreshKey))
      .catch((e) => {
        console.error('Retry failed lines failed', e);
        emitToast(serverReason(e) ?? "Couldn't retry those lines. Check the engine and try again.");
      })
      .finally(() => setRetrying(false));
  }, [failedLineIds, refreshKey]);

  const shown = failedLineIds.length > 0;
  useEffect(() => {
    onShownChange?.(shown);
    return () => onShownChange?.(false);
  }, [shown, onShownChange]);

  if (!shown) return null;

  const retryLabel = `Retry ${plural(failedLineIds.length, 'line', 'lines')}`;
  const retryButton = (
    <button
      type="button"
      className={step === 'retry' ? 'btn-primary' : 'btn-glass'}
      onClick={handleRetry}
      disabled={retrying || renderActive || sentAt === refreshKey}
      data-testid="failed-lines-retry"
    >
      {retrying ? 'Retrying…' : retryLabel}
    </button>
  );

  return (
    <section className="failed-lines" aria-label="Failed lines" data-testid="failed-lines-banner">
      <CircleAlert size={16} aria-hidden="true" className="failed-lines__icon" />
      {/* Only the summary is the alert: opening the list must not re-announce it. */}
      <div className="failed-lines__text" role="alert">
        <strong>
          {totalLines > failedLineIds.length
            ? `${failedLineIds.length.toLocaleString()} of ${plural(totalLines, 'line', 'lines')} failed`
            : `${plural(failedLineIds.length, 'line', 'lines')} failed`}
        </strong>
        <span>Because {reason}.{renderActive ? ' Retry waits for the current render.' : ''}</span>
      </div>
      <div className="failed-lines__actions">
        {step === 'engine-settings' && onOpenEngineSettings && (
          <button type="button" className="btn-primary" onClick={onOpenEngineSettings} data-testid="failed-lines-engine-settings">
            Open engine settings
          </button>
        )}
        {step === 'switch-voice' && onSwitchVoice && (
          <button type="button" className="btn-primary" onClick={onSwitchVoice} data-testid="failed-lines-switch-voice">
            Switch voice
          </button>
        )}
        <button
          type="button"
          className="btn-glass"
          aria-expanded={showLines}
          aria-controls={listId}
          onClick={() => setShowLines((v) => !v)}
          data-testid="failed-lines-toggle"
        >
          {showLines ? 'Hide failed lines' : 'Show failed lines'}
        </button>
        {retryButton}
      </div>
      <ul id={listId} className="failed-lines__list" data-testid="failed-lines-list" hidden={!showLines}>
        {showLines && failedRows.map((row) => (
          <li key={row.id}>
            <button type="button" className="failed-lines__row" onClick={() => revealLine(row.id)}>
              Line {row.line} · {row.reason}
              <span aria-hidden="true">›</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};
