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
  /** For each render still being answered, what saves have done since it was sent. */
  savedSince: Set<{ painted: Set<string>; reshaped: Set<string> }>;
  /** Lines a text commit brought in, until a save says which voice the server had for them. */
  arrived: Set<string>;
}

/** The tracker of the Cast on screen. An Undo message can outlive the Cast that showed it. */
let open: CastTracker | null = null;

function voiceKey(span: Pick<ScriptSpan, 'character_id' | 'speaker_profile_name' | 'performance_data'>): string {
  return `${span.character_id ?? ''}\u0000${span.speaker_profile_name ?? ''}\u0000${span.performance_data ? JSON.stringify(span.performance_data) : ''}`;
}

export function trackCast(chapterId: string, spans: ScriptSpan[]): CastTracker {
  open = {
    chapterId,
    voiceBySpanId: new Map(spans.map((span) => [span.id, voiceKey(span)])),
    textBySpanId: new Map(spans.map((span) => [span.id, span.text])),
    painted: new Set(),
    sending: Promise.resolve(),
    savedSince: new Set(),
    arrived: new Set(),
  };
  return open;
}

export function stopTracking(tracker: CastTracker | null): void {
  if (open === tracker) open = null;
}

/** Records a save made outside the paint queue, in whichever Cast is open on its chapter. */
export function markSavedOutside(chapterId: string, saved: SavedChange): void {
  if (open?.chapterId === chapterId) markSaved(open, saved);
}

/**
 * Records the lines a render covers, with the voices it was sent with. A refused
 * render covers none, nor a line whose words a paint has split or joined since.
 * `atSend` names the lines known when it was sent, where text sent with it can
 * bring in others: one of those painted since is not covered either.
 */
export function markSent(tracker: CastTracker, covered: Promise<ScriptSpan[]>, atSend?: Set<string>): void {
  const since = { painted: new Set<string>(), reshaped: new Set<string>() };
  tracker.savedSince.add(since);
  const known = covered.catch((): ScriptSpan[] => []);
  tracker.sending = Promise.all([tracker.sending, known]).then(([, spans]) => {
    tracker.savedSince.delete(since);
    spans.forEach((span) => {
      const isNew = Boolean(atSend && !atSend.has(span.id));
      if (since.reshaped.has(span.id) || (isNew && since.painted.has(span.id))) return;
      if (isNew) tracker.arrived.add(span.id);
      tracker.voiceBySpanId.set(span.id, voiceKey(span));
      tracker.textBySpanId.set(span.id, span.text);
    });
  });
}

/** Records one save: the lines it was sent for, and any its reply split, joined or changed. */
export function markSaved(tracker: CastTracker, { body, before, after }: SavedChange): void {
  const was = new Map(before.map((span) => [span.id, span]));
  const painted = (id: string) => {
    tracker.painted.add(id);
    tracker.savedSince.forEach((since) => since.painted.add(id));
    const old = was.get(id);
    // Its voice was read off a screen that may already have shown this paint.
    if (old && tracker.arrived.delete(id)) tracker.voiceBySpanId.set(id, voiceKey(old));
  };
  for (const span of after) {
    const old = was.get(span.id);
    if (!old || old.text !== span.text) tracker.savedSince.forEach((since) => since.reshaped.add(span.id));
    if (!old || old.text !== span.text || voiceKey(old) !== voiceKey(span)) painted(span.id);
  }
  body.assignments.forEach((entry) => entry.span_ids.forEach(painted));
  for (const range of body.range_assignments) {
    const start = before.findIndex((span) => span.id === range.start_span_id);
    const end = before.findIndex((span) => span.id === range.end_span_id);
    if (start < 0 || end < start) continue;
    before.slice(start, end + 1).forEach((span) => {
      painted(span.id);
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
