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
  /** The lines and offsets as the person saw them. */
  range: ScriptRangeAssignment;
  /** Every letter of the chapter before the painted words, as one number. */
  lead: number;
}

const letters = (text: string) => Array.from(text).filter((c) => !/\s/.test(c));
const inOrder = (spans: ScriptSpan[]) => [...spans].sort((a, b) => a.order_index - b.order_index);

function hashOf(chars: string[]): number {
  let hash = 0;
  for (const char of chars) hash = (Math.imul(hash, 31) + (char.codePointAt(0) ?? 0)) | 0;
  return hash;
}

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
  const { start_span_id, start_offset, end_span_id, end_offset } = range;
  return {
    start, end, words: all.slice(start, end).join(''), text: text.trim(), startText, endText,
    range: { start_span_id, start_offset, end_span_id, end_offset },
    lead: hashOf(all.slice(0, start)),
  };
}

/** The range covering the letters from `start` to `end`. */
function rangeAt(start: number, end: number, spans: ScriptSpan[]): ScriptRangeAssignment | null {
  let at = 0;
  let first: [string, number] | null = null;
  let last: [string, number] | null = null;
  for (const span of inOrder(spans)) {
    Array.from(span.text).forEach((char, offset) => {
      if (/\s/.test(char)) return;
      if (at === start) first = [span.id, offset];
      if (at === end - 1) last = [span.id, offset + 1];
      at += 1;
    });
  }
  if (!first || !last) return null;
  const [start_span_id, start_offset] = first as [string, number];
  const [end_span_id, end_offset] = last as [string, number];
  return { start_span_id, start_offset, end_span_id, end_offset };
}

/**
 * The painted words as they sit in `spans`: the one rule for finding anything
 * the person clicked. A line that still has its id and text is the line, even
 * when lines were added before it; only otherwise do position and words decide.
 */
export function locate(painted: PaintedAt, spans: ScriptSpan[]): PaintedAt | null {
  const textOf = (id: string) => spans.find((span) => span.id === id)?.text;
  const { start_span_id, end_span_id } = painted.range;
  if (textOf(start_span_id) === painted.startText && textOf(end_span_id) === painted.endText) {
    const there = paintedAt(painted.range, spans);
    if (there?.words === painted.words) return there;
  }
  const range = rangeAt(painted.start, painted.end, spans);
  const moved = range && paintedAt(range, spans);
  if (!moved || moved.words !== painted.words) return null;
  // Text added or removed earlier shifts every position after it. The same
  // words at the old position are then another copy, unless there is only one.
  if (moved.lead !== painted.lead) {
    const chapter = inOrder(spans).flatMap((span) => letters(span.text)).join('');
    if (chapter.indexOf(painted.words) !== chapter.lastIndexOf(painted.words)) return null;
  }
  return moved;
}

/**
 * The first current line holding some of `painted`: the part of the words on
 * it, and what is left after that part. Null when the words are not there.
 */
export function firstPiece(painted: PaintedAt, spans: ScriptSpan[]) {
  const found = locate(painted, spans);
  if (!found) return null;
  const ordered = inOrder(spans);
  let at = 0;
  for (const [index, span] of ordered.entries()) {
    const from = at;
    at += letters(span.text).length;
    const start = Math.max(from, found.start);
    const end = Math.min(at, found.end);
    if (end <= start) continue;
    const offsets: number[] = [];
    Array.from(span.text).forEach((char, offset) => { if (!/\s/.test(char)) offsets.push(offset); });
    const next = end < found.end ? ordered.slice(index + 1).find((later) => letters(later.text).length > 0) : undefined;
    const rest = next
      ? paintedAt({ ...found.range, start_span_id: next.id, start_offset: Array.from(next.text).findIndex((c) => !/\s/.test(c)) }, spans)
      : null;
    return {
      span,
      at: { start, end },
      whole: start === from && end === at,
      range: { start_span_id: span.id, start_offset: offsets[start - from], end_span_id: span.id, end_offset: offsets[end - from - 1] + 1 },
      rest,
    };
  }
  return null;
}

/** A whole line as a range, so it can be found again the same way. */
export function wholeLine(id: string, spans: ScriptSpan[]): ScriptRangeAssignment {
  const text = spans.find((span) => span.id === id)?.text ?? '';
  return { start_span_id: id, start_offset: 0, end_span_id: id, end_offset: Array.from(text).length };
}
