import type { ScriptAssignment, ScriptRangeAssignment, ScriptSpan } from '@/types';
import { linePositions, paintedAt, rangeAt, type PaintedAt } from './rangeByPosition';

/** One paint as the person made it, with the lines it was made on. */
export type PaintEntry = { spans: ScriptSpan[] } & (
  | { kind: 'assign'; assignment: ScriptAssignment }
  | { kind: 'range'; range: ScriptRangeAssignment; painted: PaintedAt | null }
);

type Stretch = { start: number; end: number };

function stretchesOf(entry: PaintEntry): Stretch[] {
  if (entry.kind === 'range') return entry.painted ? [entry.painted] : [];
  const positions = linePositions(entry.spans);
  return entry.assignment.span_ids.flatMap((id) => positions.get(id) ?? []);
}

function without(from: Stretch, covers: Stretch[]): Stretch[] {
  return covers.reduce((left, cover) => left.flatMap((part) => (
    cover.end <= part.start || cover.start >= part.end
      ? [part]
      : [{ start: part.start, end: cover.start }, { start: cover.end, end: part.end }].filter((p) => p.end > p.start)
  )), [from]);
}

/**
 * The kept (unsent) paints once `newer` has been made: whatever it covers is
 * dropped, so sending them again can never undo a later choice. A cue is the
 * exception when the newer paint says nothing about cues: it is kept, with
 * the newer voice.
 */
export function supersede(kept: PaintEntry[], newer: PaintEntry): PaintEntry[] {
  const covers = stretchesOf(newer);
  const next = newer.kind === 'range' ? newer.range : newer.assignment;
  const ids = new Set(newer.kind === 'assign' ? newer.assignment.span_ids : []);

  return kept.flatMap((entry): PaintEntry[] => {
    const old = entry.kind === 'range' ? entry.range : entry.assignment;
    const keepsCue = 'performance_data' in old && !('performance_data' in next);

    /** What is left of one kept stretch, as range paints over the newer lines. */
    const rest = (stretch: Stretch): PaintEntry[] => {
      const free = without(stretch, covers);
      const voices = free.map((part) => ({ part, voice: old }));
      if (keepsCue) {
        without(stretch, free).forEach((part) => voices.push({ part, voice: next }));
      }
      return voices.flatMap(({ part, voice }): PaintEntry[] => {
        const found = rangeAt(part.start, part.end, newer.spans);
        if (!found) return [];
        const range: ScriptRangeAssignment = {
          ...found,
          character_id: voice.character_id ?? null,
          speaker_profile_name: voice.speaker_profile_name ?? null,
          ...('performance_data' in old ? { performance_data: old.performance_data } : {}),
        };
        return [{ kind: 'range', range, painted: paintedAt(range, newer.spans), spans: newer.spans }];
      });
    };
    const touched = (stretch: Stretch) => covers.some((c) => c.start < stretch.end && c.end > stretch.start);

    if (entry.kind === 'range') {
      return entry.painted && touched(entry.painted) ? rest(entry.painted) : [entry];
    }
    const positions = linePositions(entry.spans);
    const untouched: string[] = [];
    const pieces = entry.assignment.span_ids.flatMap((id) => {
      const stretch = positions.get(id);
      if (stretch && touched(stretch)) return rest(stretch);
      if (!ids.has(id)) untouched.push(id);
      return [];
    });
    if (untouched.length === 0) return pieces;
    return [{ ...entry, assignment: { ...entry.assignment, span_ids: untouched } }, ...pieces];
  });
}
