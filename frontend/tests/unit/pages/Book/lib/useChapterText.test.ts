import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { useChapterText } from '@/pages/Book/lib/useChapterText';
import { emitToast } from '@/utils/toast';
import { leftSaving } from '@/utils/paintsLeftSaving';
import type { Chapter } from '@/types';

vi.mock('@/utils/toast', () => ({ emitToast: vi.fn() }));

vi.mock('@/api', () => ({
  api: {
    fetchChapter: vi.fn(),
    updateChapter: vi.fn(),
    addProcessingQueue: vi.fn(),
  },
}));

const draftChapter: Chapter = {
  id: 'ch-1',
  project_id: 'book-1',
  title: 'Draft Chapter',
  text_content: 'Original text',
  text_revision: 'rev-0',
  speaker_profile_name: null,
  sort_order: 0,
  audio_status: 'unprocessed',
  audio_file_path: null,
  text_last_modified: null,
  audio_generated_at: null,
  char_count: 13,
  word_count: 2,
  sent_count: 1,
  predicted_audio_length: null,
  audio_length_seconds: 0,
  total_segments_count: 0,
  done_segments_count: 0,
};

const producedChapter: Chapter = {
  ...draftChapter,
  id: 'ch-produced',
  audio_status: 'done',
  has_wav: true,
  text_content: 'Produced text',
};

describe('useChapterText — flush on unmount', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.fetchChapter).mockResolvedValue(draftChapter);
    vi.mocked(api.updateChapter).mockResolvedValue({
      status: 'ok',
      chapter: { ...draftChapter, text_content: 'Updated text' },
    });
    vi.mocked(api.addProcessingQueue).mockResolvedValue({ status: 'ok' });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('flushes a pending save via api.updateChapter when unmounted before the debounce fires', async () => {
    vi.useFakeTimers();

    const { result, unmount } = renderHook(() => useChapterText(draftChapter));

    // Wait for initial fetchChapter to settle.
    await act(async () => {});

    // Trigger a text change so hasTextChanges becomes true.
    act(() => {
      result.current.setText('Updated text');
    });

    // The debounce timer (1500ms) has NOT elapsed yet — do not advance timers.
    expect(api.updateChapter).not.toHaveBeenCalled();

    // Unmount before the debounce fires.
    unmount();

    // The flush must have fired the save synchronously in the cleanup.
    expect(api.updateChapter).toHaveBeenCalledTimes(1);
    expect(api.updateChapter).toHaveBeenCalledWith('ch-1', { text_content: 'Updated text', base_revision: 'rev-0' });
  });

  it('does NOT double-save when the debounce already completed before unmount', async () => {
    vi.useFakeTimers();

    const { result, unmount } = renderHook(() => useChapterText(draftChapter));
    await act(async () => {});

    act(() => {
      result.current.setText('Updated text');
    });

    // Let the debounced save complete normally.
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });

    expect(api.updateChapter).toHaveBeenCalledTimes(1);

    // Now unmount — there should be no second call.
    unmount();

    expect(api.updateChapter).toHaveBeenCalledTimes(1);
  });

  it('saves once after a burst of keystrokes, not once per keystroke', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useChapterText(draftChapter));
    await act(async () => {});

    for (const value of ['U', 'Up', 'Upd', 'Upda', 'Update']) {
      act(() => {
        result.current.setText(value);
      });
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
    }
    expect(api.updateChapter).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    expect(api.updateChapter).toHaveBeenCalledTimes(1);
    expect(api.updateChapter).toHaveBeenCalledWith('ch-1', { text_content: 'Update', base_revision: 'rev-0' });
  });

  it('flushes the previous chapter once when the chapter changes mid-debounce', async () => {
    vi.useFakeTimers();
    const other: Chapter = { ...draftChapter, id: 'ch-2', text_content: 'Other' };
    vi.mocked(api.fetchChapter).mockImplementation(async (id: string) => (id === 'ch-2' ? other : draftChapter));
    const { result, rerender } = renderHook(({ chapter }) => useChapterText(chapter), {
      initialProps: { chapter: draftChapter },
    });
    await act(async () => {});
    act(() => {
      result.current.setText('Edited');
    });
    expect(api.updateChapter).not.toHaveBeenCalled();

    rerender({ chapter: other });
    expect(api.updateChapter).toHaveBeenCalledTimes(1);
    expect(api.updateChapter).toHaveBeenCalledWith('ch-1', { text_content: 'Edited', base_revision: 'rev-0' });

    // The old chapter's debounce must not fire a second save later.
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(api.updateChapter).toHaveBeenCalledTimes(1);
  });

  it('drops a save response that lands after the chapter changed', async () => {
    vi.useFakeTimers();
    const other: Chapter = { ...draftChapter, id: 'ch-2', text_content: 'Other' };
    vi.mocked(api.fetchChapter).mockImplementation(async (id: string) => (id === 'ch-2' ? other : draftChapter));
    let resolveSave: (value: Awaited<ReturnType<typeof api.updateChapter>>) => void = () => {};
    vi.mocked(api.updateChapter).mockImplementationOnce(
      () => new Promise((resolve) => { resolveSave = resolve; }),
    );
    const { result, rerender } = renderHook(({ chapter }) => useChapterText(chapter), {
      initialProps: { chapter: draftChapter },
    });
    await act(async () => {});
    act(() => {
      result.current.setText('Edited');
    });
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    expect(api.updateChapter).toHaveBeenCalledTimes(1);

    // The save is still in flight when the user moves to another chapter.
    rerender({ chapter: other });
    await act(async () => {});
    expect(result.current.text).toBe('Other');

    // The old chapter's response lands late: it must not become the loaded
    // chapter, or chapter two's text would autosave into chapter one.
    await act(async () => {
      resolveSave({ status: 'ok', chapter: { ...draftChapter, text_content: 'Edited' }, lost_assignments_count: 0 });
    });
    expect(result.current.chapter?.id).toBe('ch-2');
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(api.updateChapter).toHaveBeenCalledTimes(1);
  });

  it('does not flush on unmount when nothing is dirty', async () => {
    vi.useFakeTimers();
    const { unmount } = renderHook(() => useChapterText(draftChapter));
    await act(async () => {});
    unmount();
    expect(api.updateChapter).not.toHaveBeenCalled();
  });

  it('does NOT flush for produced chapters on unmount', async () => {
    vi.useFakeTimers();
    vi.mocked(api.fetchChapter).mockResolvedValue(producedChapter);

    const { result, unmount } = renderHook(() => useChapterText(producedChapter));
    await act(async () => {});

    // Produced chapters: isProduced = true, autosave is gated off.
    // setText would change text but the autosave effect bails early.
    act(() => {
      result.current.setText('Tampered text');
    });

    unmount();

    // No flush should have happened.
    expect(api.updateChapter).not.toHaveBeenCalled();
  });
});

describe('useChapterText — confirmResync queue submission', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.fetchChapter).mockResolvedValue(producedChapter);
    vi.mocked(api.updateChapter).mockResolvedValue({
      status: 'ok',
      chapter: { ...producedChapter, text_content: 'Resynced text' },
    });
    vi.mocked(api.addProcessingQueue).mockResolvedValue({ status: 'ok' });
  });

  it('re-queues the chapter without force after a successful resync save, so only changed segments render', async () => {
    const { result } = renderHook(() => useChapterText(producedChapter));
    await act(async () => {});

    act(() => {
      result.current.setText('Resynced text');
    });

    let success: boolean | undefined;
    await act(async () => {
      success = await result.current.confirmResync();
    });

    expect(success).toBe(true);
    expect(api.updateChapter).toHaveBeenCalledWith('ch-produced', { text_content: 'Resynced text', base_revision: 'rev-0' });
    expect(api.addProcessingQueue).toHaveBeenCalledWith(
      producedChapter.project_id,
      producedChapter.id,
      0,
      producedChapter.speaker_profile_name || undefined,
      false,
    );
  });

  it('saves without queueing when asked to apply only', async () => {
    const { result } = renderHook(() => useChapterText(producedChapter));
    await act(async () => {});
    act(() => {
      result.current.setText('Resynced text');
    });

    await act(async () => {
      await result.current.confirmResync(false);
    });

    expect(api.updateChapter).toHaveBeenCalled();
    expect(api.addProcessingQueue).not.toHaveBeenCalled();
  });

  it('still resolves true when the queue re-submission fails, but logs the error', async () => {
    vi.mocked(api.addProcessingQueue).mockRejectedValue(new Error('queue unavailable'));
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { result } = renderHook(() => useChapterText(producedChapter));
    await act(async () => {});

    act(() => {
      result.current.setText('Resynced text');
    });

    let success: boolean | undefined;
    await act(async () => {
      success = await result.current.confirmResync();
    });

    expect(success).toBe(true);
    expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to queue chapter after resync', expect.any(Error));
    consoleErrorSpy.mockRestore();
  });
});

describe('useChapterText — base revision, conflicts and pagehide', () => {
  const revised: Chapter = { ...draftChapter, text_revision: 'rev-1' };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.fetchChapter).mockResolvedValue(revised);
    vi.mocked(api.updateChapter).mockResolvedValue({
      status: 'ok',
      chapter: { ...revised, text_content: 'Updated text', text_revision: 'rev-2' },
      lost_assignments_count: 0,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends the revision the edit started from, then the new one after a save', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useChapterText(revised));
    await act(async () => {});
    act(() => result.current.setText('Updated text'));
    await act(async () => { vi.advanceTimersByTime(1500); });
    expect(api.updateChapter).toHaveBeenLastCalledWith('ch-1', { text_content: 'Updated text', base_revision: 'rev-1' });

    act(() => result.current.setText('Updated again'));
    await act(async () => { vi.advanceTimersByTime(1500); });
    expect(api.updateChapter).toHaveBeenLastCalledWith('ch-1', { text_content: 'Updated again', base_revision: 'rev-2' });
  });

  it('keeps the draft on a 409, offers the server copy, and stops retrying', async () => {
    vi.useFakeTimers();
    const conflict = Object.assign(new Error('conflict'), { status: 409 });
    vi.mocked(api.updateChapter).mockRejectedValue(conflict);
    const { result } = renderHook(() => useChapterText(revised));
    await act(async () => {});
    act(() => result.current.setText('My typing'));
    await act(async () => { vi.advanceTimersByTime(1500); });

    expect(result.current.text).toBe('My typing');
    expect(result.current.saveState).toBe('conflict');
    expect(result.current.conflict).toBe(true);
    expect(emitToast).toHaveBeenCalledTimes(1);
    const [, action, options] = vi.mocked(emitToast).mock.calls[0];
    expect(options?.tone).toBe('error');
    expect(action?.label).toBe('Load server copy');

    // More typing does not re-send the stale base.
    act(() => result.current.setText('My typing more'));
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(api.updateChapter).toHaveBeenCalledTimes(1);

    // The toast action swaps in the server copy.
    vi.mocked(api.fetchChapter).mockResolvedValue({ ...revised, text_content: 'Server text', text_revision: 'rev-9' });
    await act(async () => { action?.onClick(); });
    expect(result.current.text).toBe('Server text');
    expect(result.current.saveState).toBe('idle');
  });

  it('flushes a waiting edit on pagehide with keepalive and the base revision', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useChapterText(revised));
    await act(async () => {});
    act(() => result.current.setText('Typed just now'));
    expect(api.updateChapter).not.toHaveBeenCalled();

    act(() => { window.dispatchEvent(new Event('pagehide')); });
    expect(api.updateChapter).toHaveBeenCalledTimes(1);
    expect(api.updateChapter).toHaveBeenCalledWith(
      'ch-1',
      { text_content: 'Typed just now', base_revision: 'rev-1' },
      { keepalive: true },
    );

    // The debounce must not send it a second time.
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(api.updateChapter).toHaveBeenCalledTimes(1);
  });

  it('never saves without a base revision when the full chapter did not load', async () => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    // The list row has no revision; the full read fails, so none ever arrives.
    const listRow: Chapter = { ...draftChapter, text_revision: undefined };
    vi.mocked(api.fetchChapter).mockRejectedValue(new Error('offline'));
    const { result, unmount } = renderHook(() => useChapterText(listRow));
    await act(async () => {});
    act(() => result.current.setText('Typed over text it never loaded'));
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(result.current.saveState).toBe('error');

    act(() => { window.dispatchEvent(new Event('pagehide')); });
    let resynced: boolean | undefined;
    await act(async () => { resynced = await result.current.confirmResync(false); });
    expect(resynced).toBe(false);
    unmount();
    expect(api.updateChapter).not.toHaveBeenCalled();
    consoleErrorSpy.mockRestore();
  });

  it('adopts the revision a pagehide flush wrote, so a restored page does not conflict with itself', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useChapterText(revised));
    await act(async () => {});
    act(() => result.current.setText('Updated text'));
    await act(async () => { window.dispatchEvent(new Event('pagehide')); });
    expect(result.current.chapter?.text_revision).toBe('rev-2');

    act(() => result.current.setText('Updated after restore'));
    await act(async () => { vi.advanceTimersByTime(1500); });
    expect(api.updateChapter).toHaveBeenLastCalledWith('ch-1', { text_content: 'Updated after restore', base_revision: 'rev-2' });
  });

  it('puts the edit back as waiting when the pagehide flush is refused (keepalive body too large)', async () => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(api.updateChapter).mockRejectedValueOnce(new TypeError('keepalive body too large'));
    const { result, unmount } = renderHook(() => useChapterText(revised));
    await act(async () => {});
    act(() => result.current.setText('Long chapter edit'));
    await act(async () => { window.dispatchEvent(new Event('pagehide')); });
    expect(api.updateChapter).toHaveBeenCalledTimes(1);

    // The page stayed (or came back): leaving the chapter still saves it, once.
    unmount();
    expect(api.updateChapter).toHaveBeenCalledTimes(2);
    expect(api.updateChapter).toHaveBeenLastCalledWith('ch-1', { text_content: 'Long chapter edit', base_revision: 'rev-1' });
    consoleErrorSpy.mockRestore();
  });

  it('reports a conflict when a resync commit is refused as stale', async () => {
    const produced: Chapter = { ...revised, audio_status: 'done', has_wav: true };
    vi.mocked(api.fetchChapter).mockResolvedValue(produced);
    vi.mocked(api.updateChapter).mockRejectedValue(Object.assign(new Error('conflict'), { status: 409 }));
    const { result } = renderHook(() => useChapterText(produced));
    await act(async () => {});
    act(() => result.current.setText('Edited produced text'));
    let saved: boolean | undefined;
    await act(async () => { saved = await result.current.confirmResync(); });
    expect(saved).toBe(false);
    expect(result.current.conflict).toBe(true);
    expect(result.current.text).toBe('Edited produced text');
    expect(vi.mocked(emitToast).mock.calls[0][1]?.label).toBe('Load server copy');
    expect(api.addProcessingQueue).not.toHaveBeenCalled();
  });

  it('does nothing on pagehide when no edit is waiting', async () => {
    const { unmount } = renderHook(() => useChapterText(revised));
    await act(async () => {});
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    expect(api.updateChapter).not.toHaveBeenCalled();
    unmount();
  });
});

describe('useChapterText with Cast paints still saving', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.fetchChapter).mockResolvedValue(draftChapter);
    vi.mocked(api.updateChapter).mockResolvedValue({ status: 'ok', chapter: { ...draftChapter, text_content: 'Updated text' } });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(['autosave', 'leaving'])('saves the text after them: %s', async (how) => {
    vi.useFakeTimers();
    let done!: () => void;
    leftSaving('ch-1', new Promise<void>((resolve) => { done = resolve; }));
    const { result, unmount } = renderHook(() => useChapterText(draftChapter));
    await act(async () => {});
    act(() => { result.current.setText('Updated text'); });
    if (how === 'leaving') unmount();
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(api.updateChapter).not.toHaveBeenCalled();
    await act(async () => { done(); });
    expect(api.updateChapter).toHaveBeenCalledWith('ch-1', { text_content: 'Updated text', base_revision: 'rev-0' });
  });
});

describe('useChapterText when the page closes while a text save waits for paints', () => {
  const newest = (content: string) => ['ch-1', { text_content: content, base_revision: 'rev-0' }, { keepalive: true }];
  let done: () => void;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.mocked(api.fetchChapter).mockResolvedValue(draftChapter);
    vi.mocked(api.updateChapter).mockImplementation(async (_id, data) => ({
      status: 'ok', chapter: { ...draftChapter, text_content: data.text_content! }, lost_assignments_count: 0,
    }));
    leftSaving('ch-1', new Promise<void>((resolve) => { done = resolve; }));
  });
  afterEach(async () => {
    await act(async () => { done(); });
    vi.useRealTimers();
  });

  const type = async (result: { current: ReturnType<typeof useChapterText> }, text: string) => {
    act(() => { result.current.setText(text); });
    await act(() => vi.advanceTimersByTimeAsync(1600));
  };
  const close = () => act(async () => { window.dispatchEvent(new Event('pagehide')); });

  it.each([
    ['still in Write', false, ['Updated text']],
    ['after leaving Write', true, ['Updated text']],
    ['with more typed since', false, ['Updated text', 'Newer text']],
    ['with more typed since, after leaving Write', true, ['Updated text', 'Newer text']],
  ])('sends the newest text once, at once: %s', async (_name, leaves, typed) => {
    const { result, unmount } = renderHook(() => useChapterText(draftChapter));
    await act(async () => {});
    for (const text of typed) await type(result, text);
    if (leaves) unmount();
    expect(api.updateChapter).not.toHaveBeenCalled();
    await close();
    expect(vi.mocked(api.updateChapter).mock.calls).toEqual([newest(typed.at(-1)!)]);
    await act(async () => { done(); });
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(api.updateChapter).toHaveBeenCalledTimes(1);
  });

  it.each(['autosave', 'leaving'])('stops waiting after 10 seconds: %s', async (how) => {
    const { result, unmount } = renderHook(() => useChapterText(draftChapter));
    await act(async () => {});
    act(() => { result.current.setText('Updated text'); });
    if (how === 'leaving') unmount();
    await act(() => vi.advanceTimersByTimeAsync(how === 'leaving' ? 9_999 : 11_499));
    expect(api.updateChapter).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(api.updateChapter).toHaveBeenCalledTimes(1);
  });
});
