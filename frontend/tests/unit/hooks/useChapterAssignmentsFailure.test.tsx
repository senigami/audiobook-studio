import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { useChapterAssignments } from '@/hooks/chapter/useChapterAssignments';
import { APP_TOAST_EVENT } from '@/utils/toast';

vi.mock('@/api', () => ({ api: { saveScriptAssignments: vi.fn(), fetchSegments: vi.fn().mockResolvedValue([]) } }));

const view = { chapter_id: 'ch-1', base_revision_id: 'rev-0', paragraphs: [], spans: [{ id: 'a', order_index: 0, text: 'one' }, { id: 'b', order_index: 1, text: 'two' }], render_batches: [], audio_groups: [] };

describe('a Cast save that fails', () => {
  beforeEach(() => vi.clearAllMocks());

  it('says so, stays not saved, and Try again sends the same paint', async () => {
    const toasts: { message: string; action?: { label: string; onClick: () => void } }[] = [];
    const listen = (event: Event) => toasts.push((event as CustomEvent).detail);
    window.addEventListener(APP_TOAST_EVENT, listen);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(api.saveScriptAssignments)
      .mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 500 }))
      .mockResolvedValueOnce(view as never);
    const state = { scriptViewData: view, setScriptViewData: vi.fn(), setSegments: vi.fn() } as never;
    const loadChapter = vi.fn().mockResolvedValue(undefined);
    const visit = { isCurrent: () => true } as never;
    const { result } = renderHook(() => useChapterAssignments(state, 'ch-1', [], [], [], loadChapter, visit));

    await act(() => result.current.handleScriptAssign(['a'], 'char-1', 'Voice'));
    expect(result.current.assignFailed).toBe(true);
    expect(toasts[0].action?.label).toBe('Try again');

    // A later paint that does save must not hide the one that did not.
    vi.mocked(api.saveScriptAssignments).mockResolvedValueOnce(view as never);
    await act(() => result.current.handleScriptAssign(['b'], 'char-2', 'Voice'));
    expect(result.current.assignFailed).toBe(true);

    await act(async () => toasts[0].action?.onClick());
    expect(api.saveScriptAssignments).toHaveBeenCalledTimes(3);
    expect(vi.mocked(api.saveScriptAssignments).mock.calls[2][1].assignments[0].span_ids).toEqual(['a']);
    expect(result.current.assignFailed).toBe(false);
    window.removeEventListener(APP_TOAST_EVENT, listen);
  });

  it('stops saying Save failed once a later paint of the same line saves', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(api.saveScriptAssignments)
      .mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 500 }))
      .mockResolvedValueOnce(view as never);
    const state = { scriptViewData: view, setScriptViewData: vi.fn(), setSegments: vi.fn() } as never;
    const loadChapter = vi.fn().mockResolvedValue(undefined);
    const visit = { isCurrent: () => true } as never;
    const { result } = renderHook(() => useChapterAssignments(state, 'ch-1', [], [], [], loadChapter, visit));

    await act(() => result.current.handleScriptAssign(['a'], 'char-1', 'Voice'));
    await act(() => result.current.handleScriptAssign(['a'], 'char-2', 'Voice'));

    expect(result.current.assignFailed).toBe(false);
  });
});
