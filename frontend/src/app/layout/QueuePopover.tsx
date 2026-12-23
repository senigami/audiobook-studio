import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '@/api';
import type { Job, ProcessingQueueItem } from '@/types';
import { isMainQueueSegmentItem } from '@/utils/jobSelection';
import { HAS_LIVE_ETA_STATUSES, isPendingJobStatus } from '@/utils/jobStatus';
import { LAYERS } from '@/app/layout/layering';
import {
  getProgressMemoryKey,
  getRememberedProgress,
  rememberProgress,
} from '@/components/progress/PredictiveProgressBar/progressMemory';

export interface QueuePopoverProps {
  open: boolean;
  onClose: () => void;
  /** The sidebar Queue button: the popover sits beside it and focus returns to it. */
  anchorRef: RefObject<HTMLElement | null>;
  queue: ProcessingQueueItem[];
  jobs?: Record<string, Job>;
  paused: boolean;
  onRefresh?: () => void | Promise<void>;
}

/**
 * Marks every button that toggles the popover (the sidebar panel's Queue item
 * and the hover overlay's copy). A mousedown on one is not an outside click:
 * closing there would let the click that follows reopen the popover.
 */
export const QUEUE_POPOVER_TRIGGER_ATTR = 'data-queue-popover-trigger';

type DisplayItem = ProcessingQueueItem & Partial<Job>;

const STATUS_WORDS: Record<string, string> = {
  preparing: 'Preparing',
  running: 'Rendering',
  finalizing: 'Finishing',
  queued: 'Waiting',
  waiting_for_resources: 'Waiting for resources',
};

function startOfLocalDaySeconds(now: Date): number {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return start.getTime() / 1000;
}

function titleOf(item: DisplayItem): string {
  return item.custom_title || item.chapter_title || 'Untitled job';
}

/**
 * The live queue at a glance (Safari's downloads popover): the job rendering
 * now with its progress, how many wait behind it, Pause or Resume, how many
 * finished today, and "Show all" for the full Queue page.
 *
 * Progress is the job's reported fraction, floored at what the Queue page bar
 * last showed for the same run (the shared progress store), so the two agree.
 */
export function QueuePopover({ open, onClose, anchorRef, queue, jobs = {}, paused, onRefresh }: QueuePopoverProps) {
  const navigate = useNavigate();
  const headingId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const [localPaused, setLocalPaused] = useState(paused);
  const [pauseBusy, setPauseBusy] = useState(false);
  const [pauseError, setPauseError] = useState<string | null>(null);

  useEffect(() => {
    setLocalPaused(paused);
  }, [paused]);

  const items = useMemo<DisplayItem[]>(
    () =>
      queue
        .filter((item) => !isMainQueueSegmentItem(item))
        .map((item) => {
          const live = jobs[item.id];
          if (!live) return item as DisplayItem;
          // Same reading as the Queue page row (QueueItem): the queue row's start
          // time first, and the further of the two progress values, so a stale
          // copy in one store never pulls the bar back.
          const progresses = [item.progress, live.progress].filter(
            (value): value is number => typeof value === 'number' && Number.isFinite(value),
          );
          return {
            ...item,
            ...live,
            started_at: item.started_at ?? live.started_at,
            progress: progresses.length ? Math.max(...progresses) : undefined,
          } as DisplayItem;
        }),
    [queue, jobs],
  );

  const active = items.filter((item) => HAS_LIVE_ETA_STATUSES.has(item.status));
  const pending = items.filter((item) => isPendingJobStatus(item.status));
  const current = active[0] ?? pending[0] ?? null;
  const waitingBehind = active.length + pending.length - (current ? 1 : 0);
  const dayStart = startOfLocalDaySeconds(new Date());
  const finishedToday = items.filter(
    (item) => item.status === 'done' && typeof item.completed_at === 'number' && item.completed_at >= dayStart,
  ).length;
  const hasWork = active.length + pending.length > 0;

  // The popover mounts fresh on every open, so it reads the run's last
  // shown progress from the shared floor store the Queue page bars use, and
  // records its own reading there, instead of restarting at the raw value.
  const currentIsLive = !!current && HAS_LIVE_ETA_STATUSES.has(current.status);
  const reportedFraction = current && typeof current.progress === 'number' && Number.isFinite(current.progress)
    ? Math.min(1, Math.max(0, current.progress))
    : null;
  const progressKey = currentIsLive && current ? getProgressMemoryKey(current.id, current.started_at) : undefined;
  useEffect(() => {
    if (!open || !progressKey || reportedFraction === null) return;
    rememberProgress(progressKey, Math.max(reportedFraction, getRememberedProgress(progressKey)));
  }, [open, progressKey, reportedFraction]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const panelHeight = panelRef.current?.offsetHeight ?? 0;
      const maxTop = Math.max(8, window.innerHeight - panelHeight - 8);
      setPosition({ top: Math.min(Math.max(8, rect.top), maxTop), left: rect.right + 8 });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, anchorRef]);

  // Move focus into the panel on open; Escape and a click outside close it.
  useEffect(() => {
    if (!open) return undefined;
    panelRef.current?.focus();
    const handlePointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest(`[${QUEUE_POPOVER_TRIGGER_ATTR}]`)) return;
      onClose();
    };
    document.addEventListener('mousedown', handlePointer);
    return () => document.removeEventListener('mousedown', handlePointer);
  }, [open, onClose, anchorRef]);

  if (!open) return null;

  const closeAndReturnFocus = () => {
    onClose();
    anchorRef.current?.focus();
  };

  const handlePauseToggle = async () => {
    const target = !localPaused;
    setPauseBusy(true);
    setPauseError(null);
    setLocalPaused(target);
    try {
      await api.toggleQueuePause(target);
    } catch {
      setLocalPaused(!target);
      setPauseError(target ? 'Could not pause the queue.' : 'Could not resume the queue.');
      setPauseBusy(false);
      return;
    }
    // The toggle took effect; a failed refresh afterwards must not undo it on screen.
    try {
      await onRefresh?.();
    } catch {
      // The live queue sync catches up on its own.
    } finally {
      setPauseBusy(false);
    }
  };

  const progressFraction = reportedFraction === null
    ? null
    : Math.max(reportedFraction, getRememberedProgress(progressKey));
  const percent = progressFraction === null ? null : Math.round(progressFraction * 100);
  const currentStatus = current ? STATUS_WORDS[current.status] ?? 'Waiting' : '';
  const statusLine = current
    ? localPaused && !HAS_LIVE_ETA_STATUSES.has(current.status)
      ? 'Paused'
      : percent !== null && HAS_LIVE_ETA_STATUSES.has(current.status)
        ? `${currentStatus}, ${percent}%`
        : currentStatus
    : '';

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-labelledby={headingId}
      tabIndex={-1}
      className="queue-popover"
      data-testid="queue-popover"
      style={{
        top: position?.top ?? 0,
        left: position?.left ?? 0,
        visibility: position ? 'visible' : 'hidden',
        zIndex: LAYERS.RAIL_OVERLAY + 10,
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          closeAndReturnFocus();
        }
      }}
    >
      <div className="queue-popover__header">
        <h2 id={headingId} className="queue-popover__title">Queue</h2>
        {hasWork || localPaused ? (
          <button
            type="button"
            className="queue-popover__pause"
            onClick={() => void handlePauseToggle()}
            disabled={pauseBusy}
          >
            {localPaused ? 'Resume' : 'Pause'}
          </button>
        ) : null}
      </div>

      {pauseError ? (
        <p className="queue-popover__error" role="alert">{pauseError}</p>
      ) : null}

      {current ? (
        <div className="queue-popover__current">
          <div className="queue-popover__job-title">{titleOf(current)}</div>
          {current.project_name ? <div className="queue-popover__job-meta">{current.project_name}</div> : null}
          <div className="queue-popover__job-status">{statusLine}</div>
          {progressFraction !== null && HAS_LIVE_ETA_STATUSES.has(current.status) ? (
            <progress
              className="queue-popover__progress"
              value={progressFraction}
              max={1}
              aria-label={`${titleOf(current)} progress`}
            />
          ) : null}
          {waitingBehind > 0 ? (
            <div className="queue-popover__job-meta">{waitingBehind} more waiting</div>
          ) : null}
        </div>
      ) : (
        <p className="queue-popover__empty">Nothing is rendering.</p>
      )}

      <div className="queue-popover__footer">
        <span className="queue-popover__finished">Finished today: {finishedToday}</span>
        <button
          type="button"
          className="queue-popover__show-all"
          onClick={() => {
            onClose();
            navigate('/queue');
          }}
        >
          Show all
        </button>
      </div>
    </div>
  );
}
