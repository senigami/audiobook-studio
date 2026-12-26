import type { JobKind } from '@/types';

/**
 * Every engine/kind pair the backend sends on a job, queue row or
 * queue.items frame since #554 (#337). `kind` comes from app/db/job_kind.py:
 * the voice and assembly routes write it explicitly, gateway jobs carry the
 * real engine id with `api_synthesis`, and every other row resolves to
 * `synthesis` or `mixed`. The queue drawer must show each of these the same
 * way whether the UI reads `engine` or `kind`.
 */
export interface BackendJobShape {
  label: string;
  engine: string;
  kind: JobKind;
}

export const BACKEND_JOB_SHAPES: readonly BackendJobShape[] = [
  { label: 'chapter render (xtts)', engine: 'xtts', kind: 'synthesis' },
  { label: 'chapter render (cloud engine)', engine: 'elevenlabs', kind: 'synthesis' },
  { label: 'mixed chapter render', engine: 'mixed', kind: 'mixed' },
  { label: 'voice build', engine: 'voice_build', kind: 'voice_build' },
  { label: 'voice preview', engine: 'voice_test', kind: 'voice_test' },
  { label: 'voice A/B test', engine: 'voice_ab_test', kind: 'voice_ab_test' },
  { label: 'book assembly', engine: 'audiobook', kind: 'assembly' },
  { label: 'API gateway synthesis', engine: 'xtts', kind: 'api_synthesis' },
];
