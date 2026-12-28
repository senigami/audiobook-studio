import type { ScriptSpan } from '@/types';

/**
 * What leaving Cast has to render: every line's voice when Cast opened,
 * brought up to date by each render sent from Cast, compared with the lines on
 * exit. A line counts as changed when its character, voice variant or
 * performance annotation (stage direction, cue) differs, or when it is new (a
 * word or range brush split a segment, giving it a fresh id). Comparing voices
 * rather than counting assign calls means a repaint back to the original voice
 * queues nothing.
 */
export interface CastTracker {
  chapterId: string;
  voiceBySpanId: Map<string, string>;
  /** Settles once every render sent so far has been answered and recorded. */
  sending: Promise<unknown>;
}

function voiceKey(span: Pick<ScriptSpan, 'character_id' | 'speaker_profile_name' | 'performance_data'>): string {
  return `${span.character_id ?? ''}\u0000${span.speaker_profile_name ?? ''}\u0000${span.performance_data ? JSON.stringify(span.performance_data) : ''}`;
}

export function trackCast(chapterId: string, spans: ScriptSpan[]): CastTracker {
  return { chapterId, voiceBySpanId: new Map(spans.map((span) => [span.id, voiceKey(span)])), sending: Promise.resolve() };
}

/** Records the lines a render covers, with the voices it was sent with. A refused render covers none. */
export function markSent(tracker: CastTracker, covered: Promise<ScriptSpan[]>): void {
  const known = covered.catch((): ScriptSpan[] => []);
  tracker.sending = Promise.all([tracker.sending, known]).then(([, spans]) => {
    spans.forEach((span) => tracker.voiceBySpanId.set(span.id, voiceKey(span)));
  });
}

export function changedSpanIds(tracker: CastTracker, spans: ScriptSpan[]): string[] {
  return spans
    .filter((span) => tracker.voiceBySpanId.get(span.id) !== voiceKey(span))
    .map((span) => span.id);
}
