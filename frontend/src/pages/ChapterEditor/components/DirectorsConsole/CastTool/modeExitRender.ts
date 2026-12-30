import type { ScriptSpan } from '@/types';
import type { SavedChange } from './MutationCollector';

/**
 * What leaving Cast has to render: the lines a saved paint changed, whose voice
 * or performance annotation (stage direction, cue) or text now differs from
 * when Cast opened, or from the last render sent from Cast. A repaint back to
 * the original voice queues nothing, and nor do lines changed any other way,
 * such as by an edit in Write.
 *
 * A word paint is the exception. The server drops the audio of the lines it
 * touches, so those are rendered even when painted back.
 */
export interface CastTracker {
  chapterId: string;
  voiceBySpanId: Map<string, string>;
  textBySpanId: Map<string, string>;
  /** Lines a saved paint changed. */
  painted: Set<string>;
  /** Settles once every render sent so far has been answered and recorded. */
  sending: Promise<unknown>;
}

function voiceKey(span: Pick<ScriptSpan, 'character_id' | 'speaker_profile_name' | 'performance_data'>): string {
  return `${span.character_id ?? ''}\u0000${span.speaker_profile_name ?? ''}\u0000${span.performance_data ? JSON.stringify(span.performance_data) : ''}`;
}

export function trackCast(chapterId: string, spans: ScriptSpan[]): CastTracker {
  return {
    chapterId,
    voiceBySpanId: new Map(spans.map((span) => [span.id, voiceKey(span)])),
    textBySpanId: new Map(spans.map((span) => [span.id, span.text])),
    painted: new Set(),
    sending: Promise.resolve(),
  };
}

/** Records the lines a render covers, with the voices it was sent with. A refused render covers none. */
export function markSent(tracker: CastTracker, covered: Promise<ScriptSpan[]>): void {
  const known = covered.catch((): ScriptSpan[] => []);
  tracker.sending = Promise.all([tracker.sending, known]).then(([, spans]) => {
    spans.forEach((span) => {
      tracker.voiceBySpanId.set(span.id, voiceKey(span));
      tracker.textBySpanId.set(span.id, span.text);
    });
  });
}

/** Records one save: the lines it was sent for, and any its reply split, joined or changed. */
export function markSaved(tracker: CastTracker, { body, before, after }: SavedChange): void {
  const was = new Map(before.map((span) => [span.id, span]));
  for (const span of after) {
    const old = was.get(span.id);
    if (!old || old.text !== span.text || voiceKey(old) !== voiceKey(span)) tracker.painted.add(span.id);
  }
  body.assignments.forEach((entry) => entry.span_ids.forEach((id) => tracker.painted.add(id)));
  for (const range of body.range_assignments) {
    const start = before.findIndex((span) => span.id === range.start_span_id);
    const end = before.findIndex((span) => span.id === range.end_span_id);
    if (start < 0 || end < start) continue;
    before.slice(start, end + 1).forEach((span) => {
      tracker.painted.add(span.id);
      tracker.voiceBySpanId.delete(span.id);
    });
  }
}

export function changedSpanIds(tracker: CastTracker, spans: ScriptSpan[]): string[] {
  return spans
    .filter((span) => tracker.painted.has(span.id)
      && (tracker.voiceBySpanId.get(span.id) !== voiceKey(span) || tracker.textBySpanId.get(span.id) !== span.text))
    .map((span) => span.id);
}
