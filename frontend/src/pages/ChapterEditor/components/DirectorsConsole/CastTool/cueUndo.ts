import { api } from '@/api';
import { isStageDirection, spanCue } from '@/pages/ChapterEditor/castBrush';
import type { ScriptRangeAssignment, ScriptSpan } from '@/types';
import type { PerformanceData } from '@/types/performanceScript';
import type { SavedChange } from './MutationCollector';
import { firstPiece, paintedAt, wholeLine, type PaintedAt } from './rangeByPosition';

/** The words one cue was removed from, and the data they had. */
export interface RemovedCue {
  id: string;
  painted: PaintedAt;
  data: PerformanceData;
}

/** The cues a removal from these lines, or from these words, takes away. */
export function cuesUnder(target: { lineIds: string[] } | { range: ScriptRangeAssignment }, spans: ScriptSpan[]): RemovedCue[] {
  if ('lineIds' in target) {
    return target.lineIds.flatMap((id) => {
      const span = spans.find((candidate) => candidate.id === id);
      const painted = span && spanCue(span) ? paintedAt(wholeLine(id, spans), spans) : null;
      return painted && span?.performance_data ? [{ id, painted, data: span.performance_data }] : [];
    });
  }
  const cues: RemovedCue[] = [];
  let left = paintedAt(target.range, spans);
  while (left) {
    const piece = firstPiece(left, spans);
    if (!piece) break;
    const { span } = piece;
    if (spanCue(span) && span.performance_data) {
      cues.push({ id: span.id, painted: paintedAt(piece.range, spans)!, data: span.performance_data });
    }
    left = piece.rest;
  }
  return cues;
}

/**
 * Put removed cues back on the words they came from, wherever those words are
 * now. Only a line still as the removal left it is written: not one that has a
 * newer cue or has become a stage direction.
 */
export async function restoreCues(chapterId: string, removed: RemovedCue[], onSaved?: (saved: SavedChange) => void) {
  let view = await api.fetchScriptView(chapterId);
  let restored = 0;
  let refusal: string | null = null;
  for (const { painted, data } of removed) {
    let left: PaintedAt | null = painted;
    while (left) {
      const piece = firstPiece(left, view.spans);
      if (!piece) {
        refusal = 'Could not undo. This line has changed.';
        break;
      }
      left = piece.rest;
      const { span } = piece;
      const now = spanCue(span);
      if (isStageDirection(span)) refusal = 'Could not undo. This line has changed.';
      else if (now && JSON.stringify(now) !== JSON.stringify(data.performance)) refusal = 'Could not undo. This line has a newer cue.';
      if (isStageDirection(span) || now) continue;
      const change = {
        character_id: span.character_id,
        speaker_profile_name: span.speaker_profile_name,
        performance_data: span.performance_data ? { ...span.performance_data, performance: data.performance } : data,
      };
      const body = {
        assignments: piece.whole ? [{ span_ids: [span.id], ...change }] : [],
        range_assignments: piece.whole ? [] : [{ ...piece.range, ...change }],
      };
      const before = view.spans;
      view = await api.saveScriptAssignments(chapterId, { base_revision_id: view.base_revision_id, ...body });
      onSaved?.({ body, before, after: view.spans });
      restored += 1;
    }
  }
  return { restored, refusal };
}
