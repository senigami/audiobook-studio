import { vi } from 'vitest';
import { api } from '@/api';
import type { PerformanceData } from '@/types/performanceScript';
import type { ScriptAssignmentsUpdate, ScriptSpan, ScriptViewResponse } from '@/types';

const save = vi.mocked(api.saveScriptAssignments);

type Row = { id: string; text: string; voice: string | null; data?: PerformanceData | null };

export const cued = (note: string | null): PerformanceData => ({ kind: 'narration', rendering: {}, performance: note ? { acting_note: note } : null });
const noteOf = (data?: PerformanceData | null) => data?.performance?.acting_note;
const isMark = (data?: PerformanceData | null) => data?.kind === 'stage_direction';

/**
 * A fake chapter that splits lines for range paints and then joins same-voice
 * neighbours, the left line keeping its id, as the server does.
 */
export function fakeServer(initial: Partial<Row> | Row[] = {}) {
  let rows: Row[] = Array.isArray(initial) ? initial : [{ id: 'a', text: 'one two three four five.', voice: null, ...initial }, { id: 'b', text: 'six seven.', voice: null }];
  let made = 0;
  const sent: ScriptAssignmentsUpdate[] = [];
  const spans = () => rows.map((row, order_index) => ({ id: row.id, order_index, text: row.text, character_id: row.voice, speaker_profile_name: null, performance_data: row.data ?? null }) as unknown as ScriptSpan);
  // Only a word paint joins lines, and only next to what it painted.
  const join = (painted: Set<string>) => {
    for (let i = 0; i < rows.length - 1;) {
      const [left, right] = [rows[i], rows[i + 1]];
      if ((painted.has(left.id) || painted.has(right.id)) && left.voice === right.voice && JSON.stringify(left.data ?? null) === JSON.stringify(right.data ?? null) && !/[.!?]\s*$/.test(left.text)) {
        rows.splice(i, 2, { ...left, text: left.text + right.text });
        painted.add(left.id);
      } else i += 1;
    }
  };
  let revision = 0;
  const view = () => ({ chapter_id: 'ch-1', base_revision_id: `r${revision}`, paragraphs: [], spans: spans() }) as unknown as ScriptViewResponse;
  const apply = (payload: ScriptAssignmentsUpdate) => {
    const painted = new Set<string>();
    for (const range of payload.range_assignments ?? []) {
      const first = rows.findIndex((r) => r.id === range.start_span_id);
      const last = rows.findIndex((r) => r.id === range.end_span_id);
      if (first < 0 || last < 0) throw Object.assign(new Error('gone'), { status: 409 });
      rows = rows.flatMap((row, i) => {
        if (i < first || i > last) return [row];
        const from = i === first ? range.start_offset : 0;
        const to = i === last ? range.end_offset : row.text.length;
        const parts = [
          { ...row, text: row.text.slice(0, from) },
          { ...row, text: row.text.slice(from, to), voice: range.character_id || null, ...('performance_data' in range ? { data: range.performance_data } : {}) },
          { ...row, text: row.text.slice(to) },
        ].filter((part) => part.text.length > 0).map((part, n) => (n === 0 ? part : { ...part, id: `n${(made += 1)}` }));
        for (const part of parts) if (part.text === row.text.slice(from, to)) painted.add(part.id);
        return parts;
      });
    }
    for (const entry of payload.assignments ?? []) {
      rows = rows.map((row) => (entry.span_ids.includes(row.id) ? { ...row, voice: entry.character_id ?? null, ...('performance_data' in entry ? { data: entry.performance_data } : {}) } : row));
    }
    if (painted.size > 0) join(painted);
    revision += 1;
    return view();
  };
  save.mockImplementation(async (_id, payload) => {
    sent.push(payload);
    return apply(payload);
  });
  const fail = (status?: number, message = 'no') => save.mockImplementationOnce(async (_id, payload) => {
    sent.push(payload);
    throw Object.assign(new Error(message), { status });
  });
  const words = () => rows.flatMap((row) => row.text.split(' ').filter(Boolean).map((w) => `${w}:${row.voice ?? '-'}${noteOf(row.data) ? `+${noteOf(row.data)}` : ''}${isMark(row.data) ? '#' : ''}`)).join(' ');
  /** A text save: the line's words change under any paint still waiting. */
  const edit = (id: string, text: string) => {
    rows = rows.map((row) => (row.id === id ? { ...row, text } : row));
    revision += 1;
  };
  return { spans, sent, fail, words, view, apply, edit };
}

