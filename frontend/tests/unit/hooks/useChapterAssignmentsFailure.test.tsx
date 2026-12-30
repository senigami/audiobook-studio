import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { useChapterAssignments } from '@/hooks/chapter/useChapterAssignments';
import { APP_TOAST_EVENT } from '@/utils/toast';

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
});
