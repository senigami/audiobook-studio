import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { CircleAlert } from 'lucide-react';
import { api } from '@/api';
import type { Job } from '@/types';
import { useSegmentInventory } from '@/hooks/useSegmentInventory';
import { emitToast } from '@/utils/toast';
import { isSpokenLine } from '@/pages/ChapterEditor/audiobookRendering';
import { dominantCode, explainFailure } from './failureRecovery';

interface FailedLinesBannerProps {
  /** The chapter's latest render when it ended in failure. */
  job?: Job;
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

/**
 * Shown above the status bar when a render left lines unrendered: says how
 * many lines failed and why in plain words, then offers one-click next steps
 * (retry only the failed lines, open the engine's settings, switch voice).
 */
export const FailedLinesBanner: React.FC<FailedLinesBannerProps> = ({ job, onSwitchVoice, onOpenEngineSettings, onShownChange }) => {
  const { segments, batchSpanIds, spans } = useSegmentInventory(job);
  const [retrying, setRetrying] = useState(false);
  const [showLines, setShowLines] = useState(false);
  const listId = useId();

  // Numbered the way Listen numbers its lines ("Line N"): spoken lines only,
  // in reading order. Stage directions and other unspoken spans have no audio
  // and no number, so order_index + 1 would drift past the first of them.
  const lineNumbers = useMemo(() => {
    const out: Record<string, number> = {};
    spans.filter(isSpokenLine).forEach((span, index) => { out[span.id] = index + 1; });
    return out;
  }, [spans]);

  const failed = useMemo(() => segments.filter((s) => s.phase === 'failed'), [segments]);
  const failedLineIds = useMemo(() => failed.flatMap((s) => batchSpanIds[s.id] ?? [s.id]), [failed, batchSpanIds]);
  const totalLines = useMemo(() => {
    const ids = Object.values(batchSpanIds).reduce((sum, list) => sum + list.length, 0);
    return ids || segments.length;
  }, [batchSpanIds, segments]);

  // One row per failed line, in script order, with the same reason words as
  // the banner. A batch's reason applies to each of its lines.
  const failedRows = useMemo(() => {
    const rows = failed.flatMap((s) => (batchSpanIds[s.id] ?? [s.id]).map((id) => ({
      id,
      line: lineNumbers[id],
      reason: explainFailure(s.reasonCode).reason,
    })));
    return rows.sort((a, b) => (a.line ?? Infinity) - (b.line ?? Infinity));
  }, [failed, batchSpanIds, lineNumbers]);

  const revealLine = useCallback((id: string) => {
    const el = document.querySelector<HTMLElement>(`[data-span-id="${CSS.escape(id)}"]`);
    el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    el?.focus?.();
  }, []);

  const code = useMemo(() => dominantCode(failed.map((s) => s.reasonCode)), [failed]);
  const { reason, step } = explainFailure(code);

  const handleRetry = useCallback(() => {
    setRetrying(true);
    api.generateSegments(failedLineIds)
      .catch((e) => {
        console.error('Retry failed lines failed', e);
        emitToast("Couldn't retry those lines. Check the engine and try again.");
      })
      .finally(() => setRetrying(false));
  }, [failedLineIds]);

  const shown = Boolean(job) && failedLineIds.length > 0;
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
      disabled={retrying}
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
        <span>Because {reason}.</span>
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
              {row.line ? `Line ${row.line}` : 'Line'} · {row.reason}
              <span aria-hidden="true">›</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};
