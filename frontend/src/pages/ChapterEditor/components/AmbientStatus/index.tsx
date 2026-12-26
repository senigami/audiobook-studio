import React from 'react';
import type { Job } from '@/types';
import { ACTIVE_STATUSES, isPendingJobStatus } from '@/utils/jobStatus';

interface OnAirIndicatorProps {
  /** The chapter's most relevant job, if any. */
  job?: Job;
}

function progressPercent(job: Job): number | null {
  const raw = job.progress;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  const pct = raw <= 1 ? raw * 100 : raw;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

/**
 * Ambient "On Air" light: visible from every mode while this chapter has a
 * render queued or running. Percent shows only when the job reports one.
 */
export const OnAirIndicator: React.FC<OnAirIndicatorProps> = ({ job }) => {
  const active = Boolean(job && ACTIVE_STATUSES.has(job.status));
  if (!job || !active) return null;

  let detail = 'Queued';
  if (!isPendingJobStatus(job.status)) {
    const pct = progressPercent(job);
    detail = job.status === 'finalizing' ? 'Finishing' : pct === null ? 'Rendering' : `Rendering ${pct}%`;
  }

  return (
    <span className="on-air" role="status" data-testid="on-air" aria-label={`On Air: ${detail}`}>
      <span className="on-air__dot" aria-hidden="true" />
      <span className="on-air__label">On Air</span>
      <span className="on-air__detail">{detail}</span>
    </span>
  );
};
