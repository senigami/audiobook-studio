import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { MutationCollector } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/MutationCollector';
import type { ScriptAssignmentsUpdate, ScriptSpan, ScriptViewResponse } from '@/types';

vi.mock('@/api', () => ({ api: { saveScriptAssignments: vi.fn() } }));
const save = vi.mocked(api.saveScriptAssignments);

type Row = { id: string; text: string; voice: string | null; cue?: unknown };

/** A fake chapter that splits lines for range paints, as the server does. */
function fakeServer() {
  let rows: Row[] = [{ id: 'a', text: 'one two three four', voice: null }, { id: 'b', text: 'five six', voice: null }];
  let made = 0;
  const sent: ScriptAssignmentsUpdate[] = [];
  const spans = () => rows.map((row, order_index) => ({ id: row.id, order_index, text: row.text }) as ScriptSpan);
  const view = () => ({ chapter_id: 'ch-1', base_revision_id: 'r', paragraphs: [], spans: spans() }) as unknown as ScriptViewResponse;
  const apply = (payload: ScriptAssignmentsUpdate) => {
    sent.push(payload);
    for (const range of payload.range_assignments ?? []) {
      const first = rows.findIndex((r) => r.id === range.start_span_id);
      const last = rows.findIndex((r) => r.id === range.end_span_id);
      rows = rows.flatMap((row, i) => {
        if (i < first || i > last) return [row];
        const from = i === first ? range.start_offset : 0;
        const to = i === last ? range.end_offset : row.text.length;
        const painted: Row = { ...row, text: row.text.slice(from, to), voice: range.character_id ?? null };
        if ('performance_data' in range) painted.cue = range.performance_data;
        return [{ ...row, text: row.text.slice(0, from) }, painted, { ...row, text: row.text.slice(to) }]
          .filter((part) => part.text.length > 0)
          .map((part, n) => (n === 0 ? part : { ...part, id: `n${(made += 1)}` }));
      });
    }
    for (const entry of payload.assignments ?? []) {
      rows = rows.map((row) => (entry.span_ids.includes(row.id)
        ? { ...row, voice: entry.character_id ?? null, ...('performance_data' in entry ? { cue: entry.performance_data } : {}) }
        : row));
    }
    return view();
  };
  save.mockImplementation(async (_id, payload) => apply(payload));
  const fail = (status = 500) => save.mockImplementationOnce(async () => {
    throw Object.assign(new Error('no'), { status });
  });
  /** Each word with its voice and cue, however the lines were split. */
  const words = () => rows.flatMap((row) => row.text.split(' ').filter(Boolean)
    .map((word) => `${word}:${row.voice ?? '-'}${row.cue ? '+cue' : ''}`));
  return { spans, sent, fail, words };
}

const collectorFor = () => {
  const callbacks = {
    getRevisionId: () => 'r', adoptRevision: vi.fn(), onFlushSuccess: vi.fn(),
    onConflict: vi.fn(), onError: vi.fn(), onNothingUnsent: vi.fn(),
  };
  return { collector: new MutationCollector('ch-1', callbacks), callbacks };
};

describe('Try again never undoes a later paint', () => {
  beforeEach(() => vi.clearAllMocks());

  const line = (server: ReturnType<typeof fakeServer>, c: MutationCollector, id: string, voice: string | null, cue?: unknown) => {
    c.enqueueAssign({ span_ids: [id], character_id: voice, speaker_profile_name: null, ...(cue ? { performance_data: cue as never } : {}) }, server.spans());
    return c.flush();
  };
  const words = (server: ReturnType<typeof fakeServer>, c: MutationCollector, text: string, voice: string | null, cue?: unknown) => {
    const row = server.spans().find((span) => span.text.includes(text))!;
    const start = row.text.indexOf(text);
    c.enqueueRangeAssign({
      start_span_id: row.id, start_offset: start, end_span_id: row.id, end_offset: start + text.length,
      character_id: voice, speaker_profile_name: null, ...(cue ? { performance_data: cue as never } : {}),
    }, server.spans());
    return c.flush();
  };
  type Paint = (server: ReturnType<typeof fakeServer>, c: MutationCollector) => Promise<unknown>;

  const cases: [string, Paint, Paint, string][] = [
    ['the same line', (s, c) => line(s, c, 'a', 'anna'), (s, c) => line(s, c, 'a', 'ben'), 'one:ben two:ben three:ben four:ben five:- six:-'],
    ['a whole line over words', (s, c) => words(s, c, 'two', 'anna'), (s, c) => line(s, c, 'a', 'ben'), 'one:ben two:ben three:ben four:ben five:- six:-'],
    ['words over a line', (s, c) => line(s, c, 'a', 'anna'), (s, c) => words(s, c, 'two', 'ben'), 'one:anna two:ben three:anna four:anna five:- six:-'],
    ['partly overlapping words', (s, c) => words(s, c, 'one two three', 'anna'), (s, c) => words(s, c, 'three four', 'ben'), 'one:anna two:anna three:ben four:ben five:- six:-'],
    ['clearing the voice', (s, c) => line(s, c, 'a', 'anna'), (s, c) => line(s, c, 'a', null), 'one:- two:- three:- four:- five:- six:-'],
    ['a cue over a voice', (s, c) => words(s, c, 'two', 'anna'), (s, c) => line(s, c, 'a', null, { kind: 'cue' }), 'one:-+cue two:-+cue three:-+cue four:-+cue five:- six:-'],
    ['a voice over part of a cue', (s, c) => line(s, c, 'a', 'anna', { kind: 'cue' }), (s, c) => words(s, c, 'two', 'ben'), 'one:anna+cue two:ben+cue three:anna+cue four:anna+cue five:- six:-'],
    ['another line', (s, c) => line(s, c, 'a', 'anna'), (s, c) => line(s, c, 'b', 'ben'), 'one:anna two:anna three:anna four:anna five:ben six:ben'],
  ];

  it.each(cases)('%s', async (_name, first, second, expected) => {
    const server = fakeServer();
    const { collector } = collectorFor();
    server.fail();
    await first(server, collector);
    await second(server, collector);
    await collector.retry(server.spans());

    expect(server.words().join(' ')).toBe(expected);
    expect(collector.hasUnsent).toBe(false);
  });

  it('says nothing is unsent once the kept paint is fully replaced, and sends it no more', async () => {
    const server = fakeServer();
    const { collector, callbacks } = collectorFor();
    server.fail();
    await line(server, collector, 'a', 'anna');
    await line(server, collector, 'a', 'ben');
    await collector.retry(server.spans());

    expect(callbacks.onNothingUnsent).toHaveBeenCalled();
    expect(server.sent.flatMap((p) => p.assignments ?? []).map((a) => a.character_id)).toEqual(['ben']);
  });

  it('never keeps a paint the server refused with a 409', async () => {
    const server = fakeServer();
    const { collector } = collectorFor();
    server.fail(409);
    await line(server, collector, 'a', 'anna');
    server.fail();
    await line(server, collector, 'b', 'ben');
    await collector.retry(server.spans());

    expect(server.sent.flatMap((p) => p.assignments ?? []).map((a) => a.character_id)).toEqual(['ben']);
  });
});
