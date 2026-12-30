import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { useChapterAssignments } from '@/hooks/chapter/useChapterAssignments';
import { APP_TOAST_DISMISS_EVENT, APP_TOAST_EVENT } from '@/utils/toast';

const view = { chapter_id: 'ch-1', base_revision_id: 'rev-0', paragraphs: [], spans: [{ id: 'a', order_index: 0, text: 'sat down' }, { id: 'b', order_index: 1, text: 'two' }], render_batches: [], audio_groups: [] };

vi.mock('@/api', () => ({ api: { saveScriptAssignments: vi.fn(), fetchScriptView: vi.fn(), fetchSegments: vi.fn().mockResolvedValue([]) } }));

describe('a Cast save that fails', () => {
  beforeEach(() => vi.clearAllMocks());

  it('names the words, offers no resend, shows the chapter again and stays failed until a save works', async () => {
    const toasts: { message: string; action?: unknown }[] = [];
    const listen = (event: Event) => toasts.push((event as CustomEvent).detail);
    window.addEventListener(APP_TOAST_EVENT, listen);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(api.fetchScriptView).mockResolvedValue(view as never);
    vi.mocked(api.saveScriptAssignments)
      .mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 500 }))
      .mockResolvedValueOnce(view as never);
    const setScriptViewData = vi.fn();
    const state = { scriptViewData: view, setScriptViewData, setSegments: vi.fn() } as never;
    const visit = { isCurrent: () => true } as never;
    const { result } = renderHook(() => useChapterAssignments(state, 'ch-1', [], [], [], visit));

    await act(() => result.current.handleScriptAssign(['a'], 'char-1', 'Voice'));
    expect(result.current.assignFailed).toBe(true);
    expect(toasts.map((t) => [t.message, t.action])).toEqual([["Couldn't save the voice for \u201csat down\u201d. Paint it again.", undefined]]);
    expect(setScriptViewData).toHaveBeenLastCalledWith(view);

    await act(() => result.current.handleScriptAssign(['b'], 'char-2', 'Voice'));
    expect(result.current.assignFailed).toBe(false);
    expect(api.saveScriptAssignments).toHaveBeenCalledTimes(2);
    window.removeEventListener(APP_TOAST_EVENT, listen);
  });

  it('puts the saved lines back when the chapter cannot be read, and keeps the message up', async () => {
    const toasts: { message: string; ms?: number }[] = [];
    const listen = (event: Event) => toasts.push((event as CustomEvent).detail);
    window.addEventListener(APP_TOAST_EVENT, listen);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(api.fetchScriptView).mockRejectedValue(new Error('down'));
    vi.mocked(api.saveScriptAssignments).mockRejectedValue(new Error('down'));
    const setScriptViewData = vi.fn();
    const state = { scriptViewData: view, setScriptViewData, setSegments: vi.fn() } as never;
    const visit = { isCurrent: () => true } as never;
    const { result } = renderHook(() => useChapterAssignments(state, 'ch-1', [], [], [], visit));

    await act(() => result.current.handleScriptAssign(['a'], 'char-1', 'Voice'));

    expect(setScriptViewData).toHaveBeenLastCalledWith(view);
    expect(toasts.at(-1)?.ms).toBeGreaterThanOrEqual(10000);
    window.removeEventListener(APP_TOAST_EVENT, listen);
  });

  it.each([
    ['cue', { keepVoice: true, performanceData: { kind: 'narration' as const, rendering: {}, performance: { acting_note: 'soft' } } }, "Couldn't save the cue for \u201csat down\u201d. Add it again."],
    ['cue removal', { keepVoice: true, performanceData: null }, "Couldn't remove the cue for \u201csat down\u201d. Remove it again."],
    ['voice', undefined, "Couldn't save the voice for \u201csat down\u201d. Paint it again."],
  ])('calls a lost %s by its name', async (_kind, extras, message) => {
    const toasts: { message: string }[] = [];
    const listen = (event: Event) => toasts.push((event as CustomEvent).detail);
    window.addEventListener(APP_TOAST_EVENT, listen);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(api.fetchScriptView).mockResolvedValue(view as never);
    vi.mocked(api.saveScriptAssignments).mockRejectedValue(new Error('boom'));
    const state = { scriptViewData: view, setScriptViewData: vi.fn(), setSegments: vi.fn() } as never;
    const visit = { isCurrent: () => true } as never;
    const { result } = renderHook(() => useChapterAssignments(state, 'ch-1', [], [], [], visit));

    await act(() => result.current.handleScriptAssign(['a'], 'char-1', 'Voice', undefined, extras));

    expect(toasts.at(-1)?.message).toBe(message);
    window.removeEventListener(APP_TOAST_EVENT, listen);
  });

  it('matches a click made after a save and before the redraw to the saved lines', async () => {
    const drawn = { ...view, spans: [{ id: 'a', order_index: 0, text: 'sat down' }] };
    const saved = { ...view, base_revision_id: 'rev-1', spans: [{ id: 'a', order_index: 0, text: 'sat ' }, { id: 'n1', order_index: 1, text: 'down' }] };
    vi.mocked(api.saveScriptAssignments).mockResolvedValue(saved as never);
    const state = { scriptViewData: drawn, setScriptViewData: vi.fn(), setSegments: vi.fn() } as never;
    const visit = { isCurrent: () => true } as never;
    // The state never changes, as on a page that has not redrawn yet.
    const { result } = renderHook(() => useChapterAssignments(state, 'ch-1', [], [], [], visit));
    const word = (start_offset: number, end_offset: number) => ({ start_span_id: 'a', start_offset, end_span_id: 'a', end_offset });

    await act(() => result.current.handleScriptAssignRange(word(0, 3), 'char-1', 'Voice'));
    await act(() => result.current.handleScriptAssignRange(word(4, 8), 'char-1', 'Voice'));

    expect(vi.mocked(api.saveScriptAssignments).mock.calls[1][1]).toMatchObject({
      base_revision_id: 'rev-1',
      range_assignments: [{ start_span_id: 'n1', start_offset: 0, end_span_id: 'n1', end_offset: 4 }],
    });
  });

  it('matches a selection made before a redraw to the lines on screen now', async () => {
    const drawn = [{ id: 'a', order_index: 0, text: 'sat down' }] as never;
    const now = { ...view, base_revision_id: 'rev-1', spans: [{ id: 'a', order_index: 0, text: 'sat ' }, { id: 'n1', order_index: 1, text: 'down' }] };
    vi.mocked(api.saveScriptAssignments).mockResolvedValue(now as never);
    const state = { scriptViewData: now, setScriptViewData: vi.fn(), setSegments: vi.fn() } as never;
    const visit = { isCurrent: () => true } as never;
    const { result } = renderHook(() => useChapterAssignments(state, 'ch-1', [], [], [], visit));

    await act(() => result.current.handleScriptAssignRange({ start_span_id: 'a', start_offset: 4, end_span_id: 'a', end_offset: 8 }, 'char-1', 'Voice', undefined, { seen: drawn }));

    expect(vi.mocked(api.saveScriptAssignments).mock.calls[0][1].range_assignments)
      .toMatchObject([{ start_span_id: 'n1', start_offset: 0, end_span_id: 'n1', end_offset: 4 }]);
  });

  it('shows and saves nothing of a cue when the words of one line are gone', async () => {
    const toasts: { message: string }[] = [];
    const listen = (event: Event) => toasts.push((event as CustomEvent).detail);
    window.addEventListener(APP_TOAST_EVENT, listen);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const now = { ...view, base_revision_id: 'rev-1', spans: [{ id: 'a', order_index: 0, text: 'stood' }, { id: 'b', order_index: 1, text: 'two' }] };
    vi.mocked(api.fetchScriptView).mockResolvedValue(now as never);
    const setScriptViewData = vi.fn();
    const state = { scriptViewData: now, setScriptViewData, setSegments: vi.fn() } as never;
    const visit = { isCurrent: () => true } as never;
    const { result } = renderHook(() => useChapterAssignments(state, 'ch-1', [], [], [], visit));
    const cue = { kind: 'narration' as const, rendering: {}, performance: { acting_note: 'soft' } };

    await act(() => result.current.handleScriptAssignEntries(
      ['a', 'b'].map((id) => ({ span_ids: [id], character_id: null, speaker_profile_name: null, performance_data: cue })),
      undefined,
      { keepVoice: true, seen: view.spans as never },
    ));

    // The preview leaves a line that no longer reads as it was seen alone.
    expect(setScriptViewData.mock.calls[0][0](now).spans[0]).toEqual(now.spans[0]);
    expect(api.saveScriptAssignments).not.toHaveBeenCalled();
    expect(toasts.at(-1)?.message).toBe("Couldn't save the cue for \u201csat down two\u201d. Add it again.");
    window.removeEventListener(APP_TOAST_EVENT, listen);
  });

  it('names each paint by its first words, five at most', async () => {
    const toasts: { message: string }[] = [];
    const listen = (event: Event) => toasts.push((event as CustomEvent).detail);
    window.addEventListener(APP_TOAST_EVENT, listen);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const texts = ['the old keeper walked slowly down', 'two', 'three', 'four', 'five', 'six', 'seven'];
    const long = { ...view, spans: texts.map((text, i) => ({ id: `s${i}`, order_index: i, text })) };
    vi.mocked(api.fetchScriptView).mockRejectedValue(new Error('down'));
    vi.mocked(api.saveScriptAssignments).mockRejectedValue(new Error('down'));
    const state = { scriptViewData: long, setScriptViewData: vi.fn(), setSegments: vi.fn() } as never;
    const visit = { isCurrent: () => true } as never;
    const { result } = renderHook(() => useChapterAssignments(state, 'ch-1', [], [], [], visit));

    await act(async () => {
      await Promise.all(long.spans.map((span) => result.current.handleScriptAssign([span.id], 'char-1', 'Voice')));
    });

    expect(toasts.at(-1)?.message).toBe("Couldn't save the voice for \u201cthe old keeper walked\u2026\u201d, \u201ctwo\u201d, \u201cthree\u201d, \u201cfour\u201d, \u201cfive\u201d and 2 more. Paint them again.");
    window.removeEventListener(APP_TOAST_EVENT, listen);
  });

  it('keeps the message up when a later paint of the same words saves', async () => {
    const dismissed: string[] = [];
    const gone = (event: Event) => dismissed.push((event as CustomEvent).detail.key);
    window.addEventListener(APP_TOAST_DISMISS_EVENT, gone);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(api.fetchScriptView).mockResolvedValue(view as never);
    vi.mocked(api.saveScriptAssignments).mockRejectedValueOnce(new Error('boom')).mockResolvedValue(view as never);
    const state = { scriptViewData: view, setScriptViewData: vi.fn(), setSegments: vi.fn() } as never;
    const visit = { isCurrent: () => true } as never;
    const { result } = renderHook(() => useChapterAssignments(state, 'ch-1', [], [], [], visit));

    await act(() => result.current.handleScriptAssign(['a'], 'char-1', 'Voice', undefined, { keepVoice: true, performanceData: null }));
    dismissed.length = 0;
    await act(() => result.current.handleScriptAssign(['a'], 'char-1', 'Voice'));

    expect(dismissed).toEqual([]);
    window.removeEventListener(APP_TOAST_DISMISS_EVENT, gone);
  });


  it('reports paints waiting until every one has been answered', async () => {
    const answers: (() => void)[] = [];
    vi.mocked(api.saveScriptAssignments).mockImplementation(() => new Promise((resolve) => { answers.push(() => resolve(view as never)); }));
    const state = { scriptViewData: view, setScriptViewData: vi.fn(), setSegments: vi.fn() } as never;
    const visit = { isCurrent: () => true } as never;
    const { result } = renderHook(() => useChapterAssignments(state, 'ch-1', [], [], [], visit));
    expect(result.current.assignPending).toBe(false);

    let saved!: Promise<unknown>;
    act(() => {
      saved = result.current.handleScriptAssign(['a'], 'char-1', 'Voice');
      void result.current.handleScriptAssignRange({ start_span_id: 'b', start_offset: 0, end_span_id: 'b', end_offset: 3 }, 'char-1', 'Voice');
    });
    expect(result.current.assignPending).toBe(true);
    await act(async () => answers[0]());
    expect(result.current.assignPending).toBe(true);
    await act(async () => { answers[1](); await saved; });

    expect(result.current.assignPending).toBe(false);
  });
});
