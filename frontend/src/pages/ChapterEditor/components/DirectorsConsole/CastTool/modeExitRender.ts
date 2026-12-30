import type { ScriptRangeAssignment, ScriptSpan } from '@/types';
import { matchRange, paintedAt } from './rangeByPosition';

/**
 * What leaving Cast has to render: every line's voice when Cast opened,
 * brought up to date by each render sent from Cast, compared with the lines on
 * exit. A line counts as changed when its character, voice variant or
 * performance annotation (stage direction, cue) differs, or when it is new (a
 * word or range brush split a segment, giving it a fresh id). Comparing voices
 * rather than counting assign calls means a repaint back to the original voice
 * queues nothing.
 *
 * A word paint is the exception. The server drops the audio of the lines it
 * touches, and a painted word can join a line that keeps its id and voice, so
 * those lines are found by the paint itself and by their text.
 */
export interface CastTracker {
  chapterId: string;
  voiceBySpanId: Map<string, string>;
  textBySpanId: Map<string, string>;
  wordsPainted: boolean;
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
    wordsPainted: false,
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

/** Records a word paint: its lines lost their audio, even when painted back to the old voice. */
export function markWordsPainted(tracker: CastTracker, spans: ScriptSpan[], painted: ScriptRangeAssignment, seen: ScriptSpan[] = spans): void {
  tracker.wordsPainted = true;
  // `painted` names lines as the person saw them.
  const words = paintedAt(painted, seen);
  const range = (words && matchRange(painted, words, spans)) || painted;
  const start = spans.findIndex((span) => span.id === range.start_span_id);
  const end = spans.findIndex((span) => span.id === range.end_span_id);
  if (start < 0 || end < start) return;
  spans.slice(start, end + 1).forEach((span) => tracker.voiceBySpanId.delete(span.id));
}

export function changedSpanIds(tracker: CastTracker, spans: ScriptSpan[]): string[] {
  return spans
    .filter((span) => tracker.voiceBySpanId.get(span.id) !== voiceKey(span)
      || (tracker.wordsPainted && tracker.textBySpanId.get(span.id) !== span.text))
    .map((span) => span.id);
}
