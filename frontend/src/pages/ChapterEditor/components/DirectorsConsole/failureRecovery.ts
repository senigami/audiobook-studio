/**
 * Guided failure recovery (s322 U6): what a failed render line means, in plain
 * words, and the one next step worth offering. Keyed by the backend's closed
 * failure codes (security.md 1.4.4). Raw backend text is never shown, and
 * nothing here knows an engine id.
 */

import type { Job } from '@/types';
import { ACTIVE_STATUSES } from '@/utils/jobStatus';

export type RecoveryStep = 'retry' | 'engine-settings' | 'switch-voice';

export interface FailureExplanation {
  /** Short reason, readable after "Line 41 · ". */
  reason: string;
  /** Step that most likely fixes it. Retry is always offered as well. */
  step: RecoveryStep;
}

const EXPLANATIONS: Record<string, FailureExplanation> = {
  timeout: { reason: 'the voice engine timed out', step: 'retry' },
  engine_unavailable: { reason: 'the voice engine is not available', step: 'engine-settings' },
  invalid_request: { reason: "this voice can't read that text", step: 'switch-voice' },
  synthesis_failed: { reason: 'the voice engine could not render it', step: 'retry' },
};

const UNKNOWN: FailureExplanation = { reason: 'the render did not finish', step: 'retry' };

export function explainFailure(code: string | null | undefined): FailureExplanation {
  return (code && EXPLANATIONS[code]) || UNKNOWN;
}

/** The code seen most often among failed lines; ties go to the first seen. */
export function dominantCode(codes: Array<string | null | undefined>): string | undefined {
  const counts = new Map<string, number>();
  for (const code of codes) {
    if (code && EXPLANATIONS[code]) counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  let best: string | undefined;
  let bestCount = 0;
  counts.forEach((count, code) => {
    if (count > bestCount) { best = code; bestCount = count; }
  });
  return best;
}

/**
 * The chapter's newest render, only when it ended in failure and nothing for
 * the chapter is still queued or running. Newest by time, not by status rank:
 * `pickRelevantJob` ranks `done` above `failed`, so an older success would
 * hide a newer failure.
 */
export function latestFailedRender(candidates: Job[]): Job | undefined {
  if (candidates.some((job) => ACTIVE_STATUSES.has(job.status))) return undefined;
  const when = (job: Job) => job.created_at ?? job.started_at ?? job.finished_at ?? 0;
  const latest = candidates.reduce<Job | undefined>((best, job) => (!best || when(job) > when(best) ? job : best), undefined);
  return latest?.status === 'failed' ? latest : undefined;
}
