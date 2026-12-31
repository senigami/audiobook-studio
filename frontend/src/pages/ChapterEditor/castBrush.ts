import type { ScriptRangeAssignment, ScriptSpan } from '@/types';
import type { PerformanceAnnotation, PerformanceData, SegmentKind } from '@/types/performanceScript';

/**
 * Shared vocabulary between the Cast inspector and the script canvas: what a
 * brush is, what a click on the canvas targets, and how stage directions and
 * cues sit in a line's canonical performance_data.
 */

export type BrushSize = 'word' | 'sentence' | 'paragraph';

/** Select does not paint; Voice paints the armed character; Stage and Cue paint annotations. */
export type CastToolKind = 'select' | 'voice' | 'stage' | 'cue';

/** What one click on the canvas covers at the current brush size. */
export type PaintTarget =
  | { kind: 'spans'; spanIds: string[]; anchorSpanId: string }
  | { kind: 'range'; range: ScriptRangeAssignment; anchorSpanId: string };

/**
 * The whole word around a character offset, a word being a run of
 * non-whitespace (the same rule as the server's range snapping). Null when the
 * offset sits on whitespace, so a click between words paints nothing.
 */
export function wordBoundsAtOffset(text: string, offset: number): { start: number; end: number } | null {
  const isWhitespace = (c: string) => /\s/.test(c);
  const at = Math.max(0, Math.min(offset, text.length));
  const onWord = at < text.length && !isWhitespace(text[at]);
  const afterWord = at > 0 && !isWhitespace(text[at - 1]);
  if (!onWord && !afterWord) return null;
  let start = onWord ? at : at - 1;
  while (start > 0 && !isWhitespace(text[start - 1])) start--;
  let end = start;
  while (end < text.length && !isWhitespace(text[end])) end++;
  return { start, end };
}

export const STAGE_DIRECTION_KIND: SegmentKind = 'stage_direction';

export function isStageDirection(span: Pick<ScriptSpan, 'performance_data'>): boolean {
  return span.performance_data?.kind === STAGE_DIRECTION_KIND;
}

export function spanCue(span: Pick<ScriptSpan, 'performance_data'>): PerformanceAnnotation | null {
  const performance = span.performance_data?.performance;
  if (!performance) return null;
  const hasEmotion = Boolean(performance.emotion?.primary);
  const delivery = performance.delivery;
  const hasDelivery = Boolean(delivery && (delivery.pace || delivery.pitch || delivery.volume || delivery.range
    || delivery.pause_before_ms != null || delivery.pause_after_ms != null || (delivery.emphasis?.length ?? 0) > 0));
  const hasNote = Boolean(performance.acting_note?.trim());
  return hasEmotion || hasDelivery || hasNote ? performance : null;
}

/** The annotation a Stage Direction paint writes. */
export function stageDirectionData(): PerformanceData {
  return { kind: STAGE_DIRECTION_KIND, rendering: {} };
}

/**
 * The annotation a cue save writes onto a line: the line keeps its spoken
 * kind (a stage direction becomes speech again, since a cue directs a spoken
 * line), and null performance removes the cue.
 */
export function cueData(span: Pick<ScriptSpan, 'performance_data' | 'character_id'>, performance: PerformanceAnnotation | null): PerformanceData | null {
  const current = span.performance_data;
  const spokenKind: SegmentKind = current && current.kind !== STAGE_DIRECTION_KIND
    ? current.kind
    : (span.character_id ? 'dialogue' : 'narration');
  if (!performance) {
    if (!current || current.kind === STAGE_DIRECTION_KIND) return null;
    const rest: PerformanceData = { ...current, performance: null };
    const keepsSomething = Object.entries(rest).some(([key, value]) => key !== 'kind' && key !== 'performance' && value != null && (key !== 'rendering' || Object.keys(value).length > 0));
    // A sound or other non-speech kind is worth keeping even with nothing else on it.
    return keepsSomething || (rest.kind !== 'dialogue' && rest.kind !== 'narration') ? rest : null;
  }
  return {
    ...(current && current.kind !== STAGE_DIRECTION_KIND ? current : { rendering: {} }),
    kind: spokenKind,
    performance,
  };
}
