import type { ScriptSpan } from '@/types';

/**
 * Leave-Cast render tracking: a snapshot of every line's voice when Cast
 * opened, compared with the lines on exit. A line counts as changed when its
 * character, voice variant or performance annotation (stage direction, cue)
 * differs, or when it is new (a word or range
 * brush split a segment, giving it a fresh id). Comparing snapshots rather
 * than counting assign calls means a repaint back to the original voice
 * queues nothing.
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

export function changedSpanIds(snapshot: AssignmentSnapshot, spans: ScriptSpan[]): string[] {
  return spans
    .filter((span) => snapshot.voiceBySpanId.get(span.id) !== voiceKey(span))
    .map((span) => span.id);
}
