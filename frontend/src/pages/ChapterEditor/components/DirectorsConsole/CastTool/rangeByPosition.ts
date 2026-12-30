import type { ScriptRangeAssignment, ScriptSpan } from '@/types';

/**
 * Where a painted range sits in the chapter, counted in non-space code points.
 * A split changes line ids and may trim spaces; it never moves a letter.
 */
export interface PaintedAt {
  start: number;
  end: number;
  words: string;
  /** The painted text as the person saw it, for the message when it cannot be saved. */
  text: string;
  startText: string;
  endText: string;
}

const letters = (text: string) => Array.from(text).filter((c) => !/\s/.test(c));
const inOrder = (spans: ScriptSpan[]) => [...spans].sort((a, b) => a.order_index - b.order_index);

export function paintedAt(range: ScriptRangeAssignment, spans: ScriptSpan[]): PaintedAt | null {
  const all: string[] = [];
  let start = -1;
  let end = -1;
  let startText = '';
  let endText = '';
  let text = '';
  let inside = false;
  for (const span of inOrder(spans)) {
    const chars = Array.from(span.text);
    if (span.id === range.start_span_id) {
      start = all.length + letters(chars.slice(0, range.start_offset).join('')).length;
      startText = span.text;
    }
    if (span.id === range.end_span_id) {
      end = all.length + letters(chars.slice(0, range.end_offset).join('')).length;
      endText = span.text;
    }
    const from = span.id === range.start_span_id ? range.start_offset : 0;
    if (span.id === range.start_span_id) inside = true;
    if (inside) text += chars.slice(from, span.id === range.end_span_id ? range.end_offset : chars.length).join('');
    if (span.id === range.end_span_id) inside = false;
    all.push(...letters(span.text));
  }
  if (start < 0 || end <= start) return null;
  return { start, end, words: all.slice(start, end).join(''), text: text.trim(), startText, endText };
}

/** Each line's place in the chapter, counted the same way as PaintedAt. */
export function linePositions(spans: ScriptSpan[]): Map<string, { start: number; end: number }> {
  const positions = new Map<string, { start: number; end: number }>();
  let at = 0;
  for (const span of inOrder(spans)) {
    const end = at + letters(span.text).length;
    positions.set(span.id, { start: at, end });
    at = end;
  }
  return positions;
}

/** Where the letters from `start` to `end` sit in `spans`, as range ends. */
export function rangeAt(start: number, end: number, spans: ScriptSpan[]) {
  let from: [string, number] | null = null;
  let to: [string, number] | null = null;
  let at = 0;
  for (const span of inOrder(spans)) {
    Array.from(span.text).forEach((char, offset) => {
      if (/\s/.test(char)) return;
      if (at === start) from = [span.id, offset];
      if (at === end - 1) to = [span.id, offset + 1];
      at += 1;
    });
  }
  if (!from || !to) return null;
  const [start_span_id, start_offset] = from as [string, number];
  const [end_span_id, end_offset] = to as [string, number];
  return { start_span_id, start_offset, end_span_id, end_offset };
}

/** The same words as a range over `spans`, or null when they are not there. */
export function matchRange(range: ScriptRangeAssignment, painted: PaintedAt, spans: ScriptSpan[]): ScriptRangeAssignment | null {
  const textOf = (id: string) => spans.find((span) => span.id === id)?.text;
  if (textOf(range.start_span_id) === painted.startText && textOf(range.end_span_id) === painted.endText) return range;

  const found = rangeAt(painted.start, painted.end, spans);
  const all = inOrder(spans).flatMap((span) => letters(span.text));
  if (!found || all.slice(painted.start, painted.end).join('') !== painted.words) return null;
  return { ...range, ...found };
}
