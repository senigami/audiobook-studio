import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { cueData, stageDirectionData } from '@/pages/ChapterEditor/castBrush';
import { fakeServer, cued } from './fakeChapter';
import { MutationCollector } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/MutationCollector';
import type { PerformanceData } from '@/types/performanceScript';
import type { ScriptSpan } from '@/types';

vi.mock('@/api', () => ({ api: { saveScriptAssignments: vi.fn() } }));
const save = vi.mocked(api.saveScriptAssignments);

type Server = ReturnType<typeof fakeServer>;

function setup(server: Server) {
  const callbacks = {
    getRevisionId: () => 'r', adoptRevision: vi.fn(), onFlushSuccess: vi.fn(), onConflict: vi.fn(),
    onError: vi.fn(), reload: vi.fn(async (): Promise<ScriptSpan[] | null> => server.spans()),
  };
  const collector = new MutationCollector('ch-1', callbacks, 100_000);
  // As on the page, which always shows lines before anything is clicked.
  collector.see(server.spans());
  return { collector, callbacks };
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
    expect(callbacks.onError.mock.calls.at(-1)![1]).toEqual([{ words: 'two', cue: false }, { words: 'three', cue: false }]);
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
const cueLine = (c: MutationCollector, view: ScriptSpan[], id: string, note: string | null) => {
  const span = view.find((s) => s.id === id)!;
  c.enqueueAssign({ span_ids: [id], character_id: span.character_id, speaker_profile_name: null, performance_data: cueData(span, note ? { acting_note: note } : null) }, view, true);
};

const cueWords = (c: MutationCollector, view: ScriptSpan[], text: string, note: string | null) => {
  const row = view.find((span) => span.text.includes(text))!;
  const start = row.text.indexOf(text);
  c.enqueueRangeAssign({
    start_span_id: row.id, start_offset: start, end_span_id: row.id, end_offset: start + text.length,
    character_id: row.character_id, speaker_profile_name: null, performance_data: cueData(row, note ? { acting_note: note } : null),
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

/*
 * Every waiting change against every change saving first, on the whole line and
 * on part of it. Each word ends with a voice, a cue note and a stage mark (#).
 */
describe('a waiting change against one that saved first', () => {
  beforeEach(() => vi.clearAllMocks());

  type Change = 'voice' | 'clear' | 'addCue' | 'removeCue' | 'stageOn' | 'stageOff';
  type Scope = 'line' | 'part';
  type Word = { voice: string | null; note: string | null; mark: boolean };
  const CHANGES: Change[] = ['voice', 'clear', 'addCue', 'removeCue', 'stageOn', 'stageOff'];
  const WORDS = ['one', 'two', 'three', 'four', 'five.'];

  /** Make a change the way Cast does, on the lines the person sees. */
  function make(c: MutationCollector, view: ScriptSpan[], change: Change, scope: Scope, who: string) {
    const span = view[0];
    const fields = {
      voice: { character_id: who, speaker_profile_name: null },
      clear: { character_id: null, speaker_profile_name: null },
      stageOn: { character_id: null, speaker_profile_name: null, performance_data: stageDirectionData() },
      stageOff: { character_id: who, speaker_profile_name: null, performance_data: null },
      addCue: { character_id: span.character_id, speaker_profile_name: null, performance_data: cueData(span, { acting_note: who }) },
      removeCue: { character_id: span.character_id, speaker_profile_name: null, performance_data: cueData(span, null) },
    }[change];
    const cueOnly = change === 'addCue' || change === 'removeCue';
    if (scope === 'line') {
      c.enqueueAssign({ span_ids: [span.id], ...fields }, view, cueOnly);
    } else {
      const start = span.text.indexOf('two');
      c.enqueueRangeAssign({ start_span_id: span.id, start_offset: start, end_span_id: span.id, end_offset: start + 3, ...fields }, view, cueOnly);
    }
  }

  /** What a change does to one word it covers. `wasMark` is what the person saw when making it. */
  function expectOn(word: Word, change: Change, who: string, wasMark: boolean, waiting: boolean): Word {
    switch (change) {
      case 'voice': return { ...word, voice: who };
      case 'clear': return { ...word, voice: null };
      case 'stageOn': return { voice: null, note: null, mark: true };
      // Saving first, it is sent as it was made and clears the line's data.
      case 'stageOff': return { voice: who, note: waiting && !word.mark ? word.note : null, mark: false };
      case 'addCue': return word.mark && !wasMark ? word : { ...word, note: who, mark: false };
      case 'removeCue': return word.mark ? word : { ...word, note: null };
    }
  }

  // The second change is made while the first is in flight, or after it has
  // saved and before the page is redrawn. Both times from the lines first seen.
  const cases = CHANGES.flatMap((waiting) => CHANGES.flatMap((first) => (['line', 'part'] as Scope[])
    .flatMap((firstScope) => (['line', 'part'] as Scope[]).flatMap((waitingScope) => ['waiting', 'saved']
      .map((when) => [when, waiting, waitingScope, first, firstScope] as const)))));

  it.each(cases)('%s %s on the %s, after %s on the %s', async (when, waiting, waitingScope, first, firstScope) => {
    // "Not a stage direction" is only offered on one, so those pairs start as one.
    const mark = waiting === 'stageOff' || first === 'stageOff';
    const start: Word = mark ? { voice: null, note: null, mark: true } : { voice: 'zed', note: 'old', mark: false };
    const server = fakeServer({ voice: start.voice, data: mark ? stageDirectionData() : cued('old') });
    const { collector } = setup(server);
    const view = server.spans();

    make(collector, view, first, firstScope, 'anna');
    const saving = collector.flush();
    if (when === 'saved') await saving;
    make(collector, view, waiting, waitingScope, 'ben');
    await collector.flush();

    const covers = (scope: Scope, text: string) => scope === 'line' || text === 'two';
    const expected = WORDS.map((text) => {
      let word = start;
      if (covers(firstScope, text)) word = expectOn(word, first, 'anna', start.mark, false);
      if (covers(waitingScope, text)) word = expectOn(word, waiting, 'ben', start.mark, true);
      return `${text}:${word.voice ?? '-'}${word.note ? `+${word.note}` : ''}${word.mark ? '#' : ''}`;
    });
    expect(server.words()).toBe(`${expected.join(' ')} six:- seven.:-`);
  });
});

describe('a cue change keeps every other field', () => {
  beforeEach(() => vi.clearAllMocks());

  const everything: PerformanceData = {
    kind: 'vocalization', performance: { acting_note: 'old' }, rendering: { audio_drama: 'spoken' },
    review: { review_notes: 'n' }, vocalization_type: 'sigh', spoken_text: 'ah', export_strategy: 's',
    sfx_type: 't', description: 'd', placement: 'p', enabled: true, duration_ms: 5, purpose: 'why',
    affects_next_segments: ['b'], inferred_state: { target_character_id: 'c', emotion: 'sad' },
  };

  it.each([['add', 'soft'], ['remove', null]])('on %s, waiting behind a paint', async (_kind, note) => {
    const server = fakeServer({ data: everything });
    const { collector } = setup(server);
    const view = server.spans();
    paint(collector, view, 'two', 'anna');
    void collector.flush();
    cueLine(collector, view, 'a', note);
    await collector.flush();

    const after = server.spans().filter((span) => span.id !== 'b').map((span) => span.performance_data);
    expect(after.length).toBeGreaterThan(1);
    for (const data of after) {
      expect(data).toEqual({ ...everything, performance: note ? { acting_note: note } : null });
    }
  });

  it('keeps a sound line a sound line when its cue was all it had', () => {
    expect(cueData({ performance_data: { kind: 'sfx', rendering: {}, performance: { acting_note: 'x' } }, character_id: null }, null)?.kind).toBe('sfx');
  });
});

describe('a paint of several lines that fails', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([['fails', 500, undefined], ['conflicts', 409, 'other']])('names every line when it %s after the lines moved', async (_how, status, revision) => {
    const server = fakeServer();
    const { collector, callbacks } = setup(server);
    const view = server.spans();
    paint(collector, view, 'two', 'anna');
    const real = save.getMockImplementation()!;
    save.mockImplementationOnce(real);
    save.mockImplementationOnce(async () => { throw Object.assign(new Error('no'), { status, base_revision_id: revision }); });
    collector.enqueueAssign({ span_ids: ['a', 'b'], character_id: 'ben', speaker_profile_name: null }, view);
    await collector.flush();

    expect(callbacks.onError.mock.calls.at(-1)![1].map((p: { words: string }) => p.words))
      .toEqual(['one two three four five.', 'six seven.']);
  });
});

describe('after a save whose reply was lost', () => {
  beforeEach(() => vi.clearAllMocks());

  it('never shows the copy from before the read-back again', async () => {
    const server = fakeServer({ data: stageDirectionData() });
    const { collector, callbacks } = setup(server);
    const view = server.spans();
    const real = save.getMockImplementation()!;
    // The second save reaches the server, but its reply does not reach us.
    save.mockImplementationOnce(real);
    save.mockImplementationOnce(async (id, payload) => {
      await real(id, payload);
      throw new Error('lost');
    });
    paint(collector, view, 'one', 'anna');
    void collector.flush();
    paint(collector, view, 'two', 'ben');
    // A cue on a line that was not a direction when seen is skipped, sending nothing.
    cueWords(collector, view.map((s) => ({ ...s, performance_data: null })), 'four', 'soft');
    await collector.flush();

    const shown = callbacks.onFlushSuccess.mock.calls.map((call) => call[0].base_revision_id);
    expect(shown).toEqual(['r1']);
  });
});

describe('a click between a read-back and its redraw', () => {
  beforeEach(() => vi.clearAllMocks());

  it('is matched to the lines that were read back', async () => {
    const server = fakeServer();
    const { collector } = setup(server);
    const view = server.spans();
    const drawn = view;
    // The chapter changes under the page, and the next save fails.
    server.apply({ base_revision_id: null, assignments: [], range_assignments: [{ start_span_id: 'a', start_offset: 0, end_span_id: 'a', end_offset: 3, character_id: 'dee', speaker_profile_name: null }] });
    server.fail(500);
    paint(collector, drawn, 'five.', 'anna');
    await collector.flush();
    paint(collector, drawn, 'three', 'ben');
    await collector.flush();

    expect(server.words()).toBe('one:dee two:- three:ben four:- five.:- six:- seven.:-');
  });
});

describe('paints that fail one after the other', () => {
  beforeEach(() => vi.clearAllMocks());

  it('names every one lost until a new paint saves', async () => {
    const server = fakeServer();
    const { collector, callbacks } = setup(server);
    const named = () => callbacks.onError.mock.calls.at(-1)![1].map((p: { words: string }) => p.words);
    server.fail(500);
    paint(collector, server.spans(), 'two', 'anna');
    await collector.flush();
    server.fail(500);
    paint(collector, server.spans(), 'three', 'ben');
    await collector.flush();
    expect(named()).toEqual(['two', 'three']);

    paint(collector, server.spans(), 'four', 'ben');
    await collector.flush();
    server.fail(500);
    paint(collector, server.spans(), 'one', 'anna');
    await collector.flush();
    expect(named()).toEqual(['one']);
  });

  it('tells a cue removal it was lost', async () => {
    const server = fakeServer({ data: cued('old') });
    const { collector } = setup(server);
    const view = server.spans();
    const onLost = vi.fn();
    server.fail(500);
    collector.enqueueAssign({ span_ids: ['a'], character_id: null, speaker_profile_name: null, performance_data: null }, view, true, onLost);
    await collector.flush();

    expect(onLost).toHaveBeenCalledTimes(1);
  });
});

describe('a cue change on lines that are gone', () => {
  beforeEach(() => vi.clearAllMocks());

  it('saves no line of it when the words of one are gone', async () => {
    const server = fakeServer({ data: cued('old') });
    const { collector, callbacks } = setup(server);
    const view = server.spans();
    collector.see(view.map((span) => (span.id === 'b' ? { ...span, text: 'changed.' } : span)));
    collector.enqueueCue(['a', 'b'].map((id) => ({ span_ids: [id], character_id: null, speaker_profile_name: null, performance_data: cued('new') })), view);
    await collector.flush();

    expect(server.sent).toHaveLength(0);
    expect(callbacks.onError.mock.calls.at(-1)![1].map((p: { words: string }) => p.words))
      .toEqual(['one two three four five.', 'six seven.']);
  });

  it('says what was saved when a later line of a removal fails', async () => {
    const server = fakeServer({ data: cued('old') });
    const { collector } = setup(server);
    const onLost = vi.fn();
    const onSaved = vi.fn();
    save.mockImplementationOnce(save.getMockImplementation()!);
    server.fail(500);
    collector.enqueueCue(['a', 'b'].map((id) => ({ span_ids: [id], character_id: null, speaker_profile_name: null, performance_data: null })), server.spans(), onLost, onSaved);
    await collector.flush();

    expect(onSaved.mock.invocationCallOrder[0]).toBeLessThan(onLost.mock.invocationCallOrder[0]);
  });
});

describe('the words a failure message names', () => {
  beforeEach(() => vi.clearAllMocks());

  it('are cleared once a paint of the same words saves, and not by another', async () => {
    const server = fakeServer();
    const { collector, callbacks } = setup(server);
    const onResaved = vi.fn();
    collector.configure('ch-1', { ...callbacks, onResaved });
    server.fail(500);
    paint(collector, server.spans(), 'two', 'anna');
    await collector.flush();
    server.fail(500);
    paint(collector, server.spans(), 'four', 'anna');
    await collector.flush();
    paint(collector, server.spans(), 'six', 'ben');
    await collector.flush();
    paint(collector, server.spans(), 'two', 'ben');
    await collector.flush();
    expect(onResaved).not.toHaveBeenCalled();
    paint(collector, server.spans(), 'four', 'ben');
    await collector.flush();

    expect(onResaved).toHaveBeenCalledTimes(1);
  });
});
