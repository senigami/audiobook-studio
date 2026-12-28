import type { ScriptSpan } from '@/types';

/**
 * Leave-Cast render tracking: a snapshot of every line's voice when Cast
 * opened, compared with the lines on exit. A line counts as changed when its
 * character, voice variant or performance annotation (stage direction, cue)
 * differs, or when it is new (a word or range
 * brush split a segment, giving it a fresh id). Comparing snapshots rather
 * than counting assign calls means a repaint back to the original voice
 * queues nothing. A render sent from Cast takes a new snapshot, so the lines it
 * covers no longer count as changed.
 */
export interface AssignmentSnapshot {
  chapterId: string;
  voiceBySpanId: Map<string, string>;
}

function voiceKey(span: Pick<ScriptSpan, 'character_id' | 'speaker_profile_name' | 'performance_data'>): string {
  return `${span.character_id ?? ''}\u0000${span.speaker_profile_name ?? ''}\u0000${span.performance_data ? JSON.stringify(span.performance_data) : ''}`;
}

export function snapshotAssignments(chapterId: string, spans: ScriptSpan[]): AssignmentSnapshot {
  return { chapterId, voiceBySpanId: new Map(spans.map((span) => [span.id, voiceKey(span)])) };
}

/** The snapshot with these lines brought up to date, for a render of only those lines. */
export function withRenderedSpans(snapshot: AssignmentSnapshot, spans: ScriptSpan[], renderedIds: string[]): AssignmentSnapshot {
  const rendered = new Set(renderedIds);
  const voiceBySpanId = new Map(snapshot.voiceBySpanId);
  spans.filter((span) => rendered.has(span.id)).forEach((span) => voiceBySpanId.set(span.id, voiceKey(span)));
  return { ...snapshot, voiceBySpanId };
}

export function changedSpanIds(snapshot: AssignmentSnapshot, spans: ScriptSpan[]): string[] {
  return spans
    .filter((span) => snapshot.voiceBySpanId.get(span.id) !== voiceKey(span))
    .map((span) => span.id);
}
