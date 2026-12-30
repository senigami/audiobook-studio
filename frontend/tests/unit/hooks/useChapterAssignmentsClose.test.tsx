/** Closing Cast, or changing chapter, with paints still waiting. */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { useChapterAssignments } from '@/hooks/chapter/useChapterAssignments';
import { paintsSaving, setOpenChapter } from '@/utils/paintsLeftSaving';
import { APP_TOAST_EVENT } from '@/utils/toast';
import { cued, fakeServer } from '../pages/ChapterEditor/components/DirectorsConsole/CastTool/fakeChapter';

vi.mock('@/api', () => ({ api: { saveScriptAssignments: vi.fn(), fetchScriptView: vi.fn(), fetchSegments: vi.fn().mockResolvedValue([]) } }));

const settle = () => act(async () => { for (let i = 0; i < 60; i += 1) await Promise.resolve(); });

/** Holds the first save until `open` is called. */
function held(server: ReturnType<typeof fakeServer>) {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => { open = resolve; });
  const save = vi.mocked(api.saveScriptAssignments);
  const real = save.getMockImplementation()!;
  save.mockImplementationOnce(async (id, payload) => { await gate; return real(id, payload); });
  vi.mocked(api.fetchScriptView).mockImplementation(async () => server.view());
  return { open: () => act(async () => { open(); }) };
}

function cast(server: ReturnType<typeof fakeServer>) {
  const setScriptViewData = vi.fn();
  const drawn = server.view();
  const state = { scriptViewData: drawn, chapter: { title: 'The Gate' }, setScriptViewData, setSegments: vi.fn() } as never;
  const visit = { isCurrent: () => true } as never;
  const hook = renderHook(
    ({ id }) => useChapterAssignments(id === 'ch-1' ? state : { scriptViewData: null, setScriptViewData, setSegments: vi.fn() } as never, id, [], [], [], visit),
    { initialProps: { id: 'ch-1' } },
  );
  return { ...hook, setScriptViewData };
}

const whole = (...ids: string[]) => ids.map((id) => ({ span_ids: [id], character_id: 'mara', speaker_profile_name: null }));
const four = () => fakeServer(['one', 'two', 'three', 'four'].map((w) => ({ id: w, text: `${w}.`, voice: null })));
const word = (start: number, end: number) => ({ start_span_id: 'a', start_offset: start, end_span_id: 'a', end_offset: end });

type Hook = ReturnType<typeof useChapterAssignments>;
const cases: [string, () => ReturnType<typeof fakeServer>, ((hook: Hook) => unknown)[], string][] = [
  ['separate words', () => fakeServer(), [
    (h) => h.handleScriptAssignRange(word(0, 3), 'mara', null),
    (h) => h.handleScriptAssignRange(word(8, 13), 'mara', null),
    (h) => h.handleScriptAssignRange(word(19, 23), 'mara', null),
  ], 'one:mara two:- three:mara four:- five:mara .:- six:- seven.:-'],
  ['lines', four, ['one', 'two', 'three'].map((id) => (h: Hook) => h.handleScriptAssign([id], 'mara', null)),
    'one.:mara two.:mara three.:mara four.:-'],
  ['a paragraph voice', four, [
    (h) => h.handleScriptAssign(['one'], 'mara', null),
    (h) => h.handleScriptAssignEntries(whole('two', 'three', 'four')),
  ], 'one.:mara two.:mara three.:mara four.:mara'],
  ['a paragraph cue', four, [
    (h) => h.handleScriptAssignEntries(
      ['one', 'two', 'three', 'four'].map((id) => ({ span_ids: [id], character_id: null, speaker_profile_name: null, performance_data: cued('soft') })),
      undefined, { keepVoice: true },
    ),
  ], 'one.:-+soft two.:-+soft three.:-+soft four.:-+soft'],
  ['a voice over stage directions', () => fakeServer(['one', 'two', 'three'].map((w) => (
    { id: w, text: `${w}.`, voice: null, data: w === 'one' ? null : { kind: 'stage_direction' as const, rendering: {}, performance: null } }
  ))), [
    (h) => h.handleScriptAssign(['one'], 'mara', null),
    (h) => h.handleScriptAssignEntries(whole('two', 'three').map((e) => ({ ...e, performance_data: null }))),
  ], 'one.:mara two.:mara three.:mara'],
];

describe('leaving Cast with paints waiting', () => {
  const toasts: string[] = [];
  const listen = (event: Event) => toasts.push((event as CustomEvent).detail.message);
  beforeEach(() => {
    vi.clearAllMocks();
    toasts.length = 0;
    window.addEventListener(APP_TOAST_EVENT, listen);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setOpenChapter('ch-1');
  });
  afterEach(() => window.removeEventListener(APP_TOAST_EVENT, listen));

  it.each(cases)('saves %s after Cast closes', async (_name, chapter, paints, saved) => {
    const server = chapter();
    const save = held(server);
    const { result, unmount, setScriptViewData } = cast(server);
    for (const paint of paints) await act(async () => { void paint(result.current); });
    unmount();
    const drawn = setScriptViewData.mock.calls.length;
    expect(paintsSaving('ch-1')).toBeDefined();
    await save.open();
    await settle();
    expect(server.words()).toBe(saved);
    expect(paintsSaving('ch-1')).toBeUndefined();
    expect(setScriptViewData.mock.calls).toHaveLength(drawn);
  });

  it('saves them for their own chapter when the chapter changes in the same page', async () => {
    const server = four();
    const save = held(server);
    const { result, rerender, setScriptViewData } = cast(server);
    await act(async () => { void result.current.handleScriptAssign(['one'], 'mara', null); });
    await act(async () => { void result.current.handleScriptAssign(['two'], 'mara', null); });
    rerender({ id: 'ch-2' });
    setOpenChapter('ch-2');
    const drawn = setScriptViewData.mock.calls.length;
    expect(result.current.assignPending).toBe(false);
    await save.open();
    await settle();
    expect(server.words()).toBe('one.:mara two.:mara three.:- four.:-');
    expect(vi.mocked(api.saveScriptAssignments).mock.calls.map((c) => [c[0], c[1].base_revision_id])).toEqual([['ch-1', 'r0'], ['ch-1', 'r1']]);
    expect(setScriptViewData.mock.calls).toHaveLength(drawn);
  });

  it.each([
    ['ch-1', "Couldn't save the voice for \u201ctwo.\u201d. Paint it again."],
    ['ch-2', "Couldn't save the voice for \u201ctwo.\u201d in \u201cThe Gate\u201d. Paint it again."],
  ])('still says what was lost after closing, with %s open', async (open, message) => {
    const server = four();
    const save = held(server);
    const { result, unmount } = cast(server);
    await act(async () => { void result.current.handleScriptAssign(['one'], 'mara', null); });
    for (const id of ['two', 'three']) {
      const range = { start_span_id: id, start_offset: 0, end_span_id: id, end_offset: id.length + 1 };
      await act(async () => { void result.current.handleScriptAssignRange(range, 'mara', null); });
    }
    unmount();
    setOpenChapter(open);
    vi.mocked(api.saveScriptAssignments).mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 500 }));
    await save.open();
    await settle();
    expect(toasts).toEqual([message]);
    // What was behind the failed one still saves.
    expect(server.words()).toBe('one.:mara two.:- three.:mara four.:-');
  });

  it('says nothing about paints of a chapter that is gone', async () => {
    const gone = Object.assign(new Error('Chapter not found'), { status: 404 });
    let refuse!: () => void;
    const gate = new Promise<void>((resolve) => { refuse = resolve; });
    vi.mocked(api.saveScriptAssignments).mockImplementation(async () => { await gate; throw gone; });
    vi.mocked(api.fetchScriptView).mockRejectedValue(gone);
    const server = { view: () => ({ chapter_id: 'ch-1', base_revision_id: 'r0', spans: [{ id: 'one', order_index: 0, text: 'one.' }, { id: 'two', order_index: 1, text: 'two.' }] }) } as never;
    const { result, unmount } = cast(server);
    await act(async () => { void result.current.handleScriptAssign(['one'], 'mara', null); });
    await act(async () => { void result.current.handleScriptAssign(['two'], 'mara', null); });
    unmount();
    await act(async () => { refuse(); });
    await settle();
    expect(toasts).toEqual([]);
  });

  it('applies no waiting paint to text a save has moved, and names the words', async () => {
    const server = fakeServer();
    let arrive!: () => void;
    const gate = new Promise<void>((resolve) => { arrive = resolve; });
    // As the route does: a paint made against an older revision is refused.
    vi.mocked(api.saveScriptAssignments).mockImplementation(async (_id, payload) => {
      await gate;
      const now = server.view().base_revision_id;
      if (payload.base_revision_id !== now) throw Object.assign(new Error('stale'), { status: 409, base_revision_id: now });
      return server.apply(payload);
    });
    vi.mocked(api.fetchScriptView).mockImplementation(async () => server.view());
    const { result, unmount } = cast(server);
    await act(async () => { void result.current.handleScriptAssignRange(word(0, 3), 'mara', null); });
    await act(async () => { void result.current.handleScriptAssignRange(word(8, 13), 'mara', null); });
    unmount();
    // The text save reaches the server before the first paint does.
    server.edit('a', 'New words. one two three four five.');
    await act(async () => { arrive(); });
    await settle();
    expect(server.words()).not.toContain('mara');
    expect(vi.mocked(api.saveScriptAssignments)).toHaveBeenCalledTimes(1);
    expect(toasts).toEqual(["Couldn't save the voice for \u201cone\u201d and \u201cthree\u201d. Paint them again."]);
  });
});
