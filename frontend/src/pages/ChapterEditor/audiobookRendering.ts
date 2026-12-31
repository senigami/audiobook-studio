import type { ScriptSpan } from '@/types';
import type { RenderingValue, SegmentKind } from '@/types/performanceScript';

/**
 * Whether the audiobook speaks a line at all: the frontend twin of the
 * server's resolves_spoken (app/domain/chunk_groups.py), which reads
 * resolve_rendering in standard_audiobook mode. A line's own rendering
 * override wins; otherwise its kind decides. Lines that are not spoken have
 * no audio in the chapter render, so Listen's playhead never lands on them.
 */
const SPOKEN_VALUES: ReadonlySet<RenderingValue> = new Set<RenderingValue>(['spoken', 'spoken_by_narrator']);

// The standard_audiobook column of the server's built-in kind x mode matrix
// (app/domain/chapters/rendering.py): only these kinds are spoken by default.
const SPOKEN_KINDS: ReadonlySet<SegmentKind> = new Set<SegmentKind>(['narration', 'dialogue', 'attribution', 'action_context']);

export function isSpokenLine(span: Pick<ScriptSpan, 'text' | 'performance_data'>): boolean {
  if (!span.text?.trim()) return false;
  const data = span.performance_data;
  if (!data) return true;
  const override = data.rendering?.standard_audiobook;
  if (override) return SPOKEN_VALUES.has(override);
  return SPOKEN_KINDS.has(data.kind);
}
