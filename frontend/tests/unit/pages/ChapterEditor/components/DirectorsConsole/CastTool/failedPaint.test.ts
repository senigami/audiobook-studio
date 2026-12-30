import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { MutationCollector } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/MutationCollector';
import type { ScriptAssignmentsUpdate, ScriptSpan, ScriptViewResponse } from '@/types';

vi.mock('@/api', () => ({ api: { saveScriptAssignments: vi.fn() } }));
const save = vi.mocked(api.saveScriptAssignments);

type Row = { id: string; text: string; voice: string | null; cue?: string | null };

/**
 * A fake chapter that splits lines for range paints and then joins same-voice
 * neighbours, the left line keeping its id, as the server does.
 */
function fakeServer() {
  let rows: Row[] = [{ id: 'a', text: 'one two three four five.', voice: null }, { id: 'b', text: 'six seven.', voice: null }];
  let made = 0;
  const sent: ScriptAssignmentsUpdate[] = [];
  const spans = () => rows.map((row, order_index) => ({ id: row.id, order_index, text: row.text, character_id: row.voice, speaker_profile_name: null, performance_data: row.cue ?? null }) as unknown as ScriptSpan);
  const join = () => {
    for (let i = 0; i < rows.length - 1;) {
      const [left, right] = [rows[i], rows[i + 1]];
      if (left.voice === right.voice && (left.cue ?? null) === (right.cue ?? null) && !/[.!?]\s*$/.test(left.text)) rows.splice(i, 2, { ...left, text: left.text + right.text });
      else i += 1;
    }
  };
  const apply = (payload: ScriptAssignmentsUpdate) => {
    for (const range of payload.range_assignments ?? []) {
      const first = rows.findIndex((r) => r.id === range.start_span_id);
      const last = rows.findIndex((r) => r.id === range.end_span_id);
      if (first < 0 || last < 0) throw Object.assign(new Error('gone'), { status: 409 });
      rows = rows.flatMap((row, i) => {
        if (i < first || i > last) return [row];
        const from = i === first ? range.start_offset : 0;
        const to = i === last ? range.end_offset : row.text.length;
        return [
          { ...row, text: row.text.slice(0, from) },
          { ...row, text: row.text.slice(from, to), voice: range.character_id || null, ...('performance_data' in range ? { cue: range.performance_data as never } : {}) },
          { ...row, text: row.text.slice(to) },
        ].filter((part) => part.text.length > 0).map((part, n) => (n === 0 ? part : { ...part, id: `n${(made += 1)}` }));
      });
    }
    for (const entry of payload.assignments ?? []) {
      rows = rows.map((row) => (entry.span_ids.includes(row.id) ? { ...row, voice: entry.character_id ?? null, ...('performance_data' in entry ? { cue: entry.performance_data as never } : {}) } : row));
    }
    join();
    return { chapter_id: 'ch-1', base_revision_id: 'r', paragraphs: [], spans: spans() } as unknown as ScriptViewResponse;
  };
  save.mockImplementation(async (_id, payload) => {
    sent.push(payload);
    return apply(payload);
  });
  const fail = (status?: number, message = 'no') => save.mockImplementationOnce(async (_id, payload) => {
    sent.push(payload);
    throw Object.assign(new Error(message), { status });
  });
  const words = () => rows.flatMap((row) => row.text.split(' ').filter(Boolean).map((w) => `${w}:${row.voice ?? '-'}${row.cue ? `+${row.cue}` : ''}`)).join(' ');
  return { spans, sent, fail, words };
}

type Server = ReturnType<typeof fakeServer>;

function setup(server: Server) {
  const callbacks = {
    getRevisionId: () => 'r', adoptRevision: vi.fn(), onFlushSuccess: vi.fn(), onConflict: vi.fn(),
    onError: vi.fn(), reload: vi.fn(async (): Promise<ScriptSpan[] | null> => server.spans()),
  };
  return { collector: new MutationCollector('ch-1', callbacks, 100_000), callbacks };
}

/** Paint `text`, as it reads on `view` (what the person can see). */
function paint(c: MutationCollector, view: ScriptSpan[], text: string, voice: string) {
  const row = view.find((span) => span.text.includes(text))!;
  const start = row.text.indexOf(text);
  c.enqueueRangeAssign({
    start_span_id: row.id, start_offset: start, end_span_id: row.id, end_offset: start + text.length,
    character_id: voice, speaker_profile_name: null,
  }, view);
}

const line = (c: MutationCollector, view: ScriptSpan[], id: string, voice: string) =>
  c.enqueueAssign({ span_ids: [id], character_id: voice, speaker_profile_name: null }, view);

const anna = (server: Server) => server.sent.filter((p) => JSON.stringify(p).includes('"anna"'));

describe('a Cast save that fails', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ['the same word', 'two', 'one:- two:ben three:- four:- five.:- six:- seven.:-'],
    ['overlapping words', 'two three', 'one:- two:ben three:ben four:- five.:- six:- seven.:-'],
    ['the neighbouring word', 'three', 'one:- two:- three:ben four:- five.:- six:- seven.:-'],
  ])('is never sent again, so a newer paint on %s wins', async (_name, text, expected) => {
    const server = fakeServer();
    const { collector, callbacks } = setup(server);
    server.fail(500);
    paint(collector, server.spans(), 'two', 'anna');
    await collector.flush();
    paint(collector, server.spans(), text, 'ben');
    await collector.flush();

    expect(server.words()).toBe(expected);
    expect(anna(server)).toHaveLength(1);
    expect(callbacks.onError.mock.calls[0][1]).toEqual([{ words: 'two', cue: false }]);
    expect(callbacks.onFlushSuccess).toHaveBeenCalled();
  });

  it('still sends what waited behind it, matched to the newest lines', async () => {
    const server = fakeServer();
    const { collector, callbacks } = setup(server);
    const before = server.spans();
    paint(collector, before, 'two', 'cleo');
    const real = save.getMockImplementation()!;
    // cleo saves and splits the line, then anna fails.
    save.mockImplementationOnce(real);
    server.fail(500);
    paint(collector, before, 'one', 'anna');
    paint(collector, before, 'three', 'ben');
    await collector.flush();

    expect(server.words()).toBe('one:- two:cleo three:ben four:- five.:- six:- seven.:-');
    expect(anna(server)).toHaveLength(1);
    expect(callbacks.onError.mock.calls[0][1]).toEqual([{ words: 'one', cue: false }]);
  });

  it('matches a whole-line paint by its words when lines merge while it waits', async () => {
    const server = fakeServer();
    const { collector } = setup(server);
    paint(collector, server.spans(), 'two', 'anna');
    await collector.flush();
    const split = server.spans();
    // Unpainting "two" joins the line again, under the first line's id.
    paint(collector, split, 'two', '');
    line(collector, split, split[0].id, 'ben');
    await collector.flush();

    expect(server.words()).toBe('one:ben two:- three:- four:- five.:- six:- seven.:-');
  });

  it('matches a paint made after a failed run to the lines read back, not the old ones', async () => {
    const server = fakeServer();
    const { collector } = setup(server);
    const before = server.spans();
    paint(collector, before, 'two', 'cleo');
    const real = save.getMockImplementation()!;
    save.mockImplementationOnce(real);
    server.fail(500);
    paint(collector, before, 'four', 'anna');
    await collector.flush();
    // The page now shows the chapter as read back.
    paint(collector, server.spans(), 'three', 'ben');
    await collector.flush();

    expect(server.words()).toBe('one:- two:cleo three:ben four:- five.:- six:- seven.:-');
  });

  it('when the chapter cannot be read back, nothing waiting is sent and all of it is named', async () => {
    const server = fakeServer();
    const { collector, callbacks } = setup(server);
    callbacks.reload.mockResolvedValue(null);
    server.fail(500);
    paint(collector, server.spans(), 'two', 'anna');
    await collector.flush();
    paint(collector, server.spans(), 'three', 'ben');
    await collector.flush();

    expect(server.sent).toHaveLength(1);
    expect(callbacks.onError.mock.calls.at(-1)![1]).toEqual([{ words: 'three', cue: false }]);
  });

  it('keeps a 409 refusal to its own message', async () => {
    const server = fakeServer();
    const { collector, callbacks } = setup(server);
    server.fail(409, 'That line is too long.');
    paint(collector, server.spans(), 'two', 'anna');
    await collector.flush();

    expect(callbacks.onError.mock.calls[0][1]).toEqual([]);
    expect(server.sent).toHaveLength(1);
  });
});

/** A cue change as Cast makes it: the line's voice as the person saw it, plus the cue. */
const cueLine = (c: MutationCollector, view: ScriptSpan[], id: string, data: string | null) => {
  const span = view.find((s) => s.id === id)!;
  c.enqueueAssign({ span_ids: [id], character_id: span.character_id, speaker_profile_name: null, performance_data: data as never }, view, true);
};

const cueWords = (c: MutationCollector, view: ScriptSpan[], text: string, data: string) => {
  const row = view.find((span) => span.text.includes(text))!;
  const start = row.text.indexOf(text);
  c.enqueueRangeAssign({
    start_span_id: row.id, start_offset: start, end_span_id: row.id, end_offset: start + text.length,
    character_id: row.character_id, speaker_profile_name: null, performance_data: data as never,
  }, view, true);
};

describe('a cue waiting behind a paint changes only the cue', () => {
  beforeEach(() => vi.clearAllMocks());

  const rest = 'six:- seven.:-';

  it.each([
    ['on the whole line', (c: MutationCollector, v: ScriptSpan[]) => { paint(c, v, 'two', 'anna'); cueLine(c, v, 'a', 'soft'); },
      `one:-+soft two:anna+soft three:-+soft four:-+soft five.:-+soft ${rest}`],
    ['after two word paints', (c: MutationCollector, v: ScriptSpan[]) => { paint(c, v, 'two', 'anna'); paint(c, v, 'four', 'ben'); cueLine(c, v, 'a', 'soft'); },
      `one:-+soft two:anna+soft three:-+soft four:ben+soft five.:-+soft ${rest}`],
    ['on some words', (c: MutationCollector, v: ScriptSpan[]) => { paint(c, v, 'two', 'anna'); cueWords(c, v, 'two three', 'soft'); },
      `one:- two:anna+soft three:-+soft four:- five.:- ${rest}`],
  ])('%s', async (_name, act, expected) => {
    const server = fakeServer();
    const { collector } = setup(server);
    act(collector, server.spans());
    await collector.flush();

    expect(server.words()).toBe(expected);
  });

  it('also when the cue is being removed', async () => {
    const server = fakeServer();
    const { collector } = setup(server);
    cueLine(collector, server.spans(), 'a', 'soft');
    await collector.flush();
    const view = server.spans();
    paint(collector, view, 'two', 'anna');
    cueLine(collector, view, 'a', null);
    await collector.flush();

    expect(server.words()).toBe(`one:- two:anna three:- four:- five.:- ${rest}`);
  });
});

describe('after a revision conflict', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sends nothing that was waiting, or painted during the read-back, and names it all', async () => {
    const server = fakeServer();
    const { collector, callbacks } = setup(server);
    save.mockImplementationOnce(async (_id, payload) => {
      server.sent.push(payload);
      throw Object.assign(new Error('changed'), { status: 409, base_revision_id: 'other' });
    });
    callbacks.reload.mockImplementation(async () => {
      paint(collector, server.spans(), 'four', 'ben');
      return server.spans();
    });
    const view = server.spans();
    paint(collector, view, 'two', 'anna');
    paint(collector, view, 'three', 'ben');
    await collector.flush();

    expect(server.sent).toHaveLength(1);
    expect(callbacks.onConflict).toHaveBeenCalledTimes(1);
    expect(callbacks.onError.mock.calls.at(-1)![1].map((p: { words: string }) => p.words)).toEqual(['two', 'three', 'four']);
  });
});

describe('Save failed clears', () => {
  beforeEach(() => vi.clearAllMocks());

  it('only for a paint made after the failure, not one already waiting', async () => {
    const server = fakeServer();
    const { collector, callbacks } = setup(server);
    server.fail(500);
    paint(collector, server.spans(), 'two', 'anna');
    paint(collector, server.spans(), 'three', 'ben');
    await collector.flush();
    paint(collector, server.spans(), 'four', 'ben');
    await collector.flush();

    expect(callbacks.onFlushSuccess.mock.calls.map((call) => call[2])).toEqual([false, true]);
  });
});
