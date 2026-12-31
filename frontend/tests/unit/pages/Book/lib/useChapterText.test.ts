import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { useChapterText } from '@/pages/Book/lib/useChapterText';
import { holdDraft } from '@/pages/Book/lib/newChapterDraft';
import { emitToast } from '@/utils/toast';
import { leftSaving } from '@/utils/paintsLeftSaving';
import type { Chapter } from '@/types';

vi.mock('@/utils/toast', () => ({ emitToast: vi.fn(), dismissToastByKey: vi.fn(), TOAST_UNDO_MS: 10000 }));

vi.mock('@/api', () => ({
  api: {
    fetchChapter: vi.fn(),
    updateChapter: vi.fn(),
    addProcessingQueue: vi.fn(),
  },
}));

beforeEach(() => window.localStorage.clear());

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

  it('keeps loading while Studio is down, then saves without a reload', async () => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const listRow: Chapter = { ...producedChapter, text_revision: undefined };
    vi.mocked(api.fetchChapter)
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue({ ...producedChapter, text_revision: 'rev-7' });
    const { result } = renderHook(() => useChapterText(listRow));
    await act(async () => {});
    expect(result.current.loading).toBe(true);
    expect(result.current.waitingForServer).toBe(true);

    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(result.current.loading).toBe(false);
    expect(result.current.waitingForServer).toBe(false);

    act(() => result.current.setText('Edited'));
    let saved: boolean | undefined;
    await act(async () => { saved = await result.current.confirmResync(false); });
    expect(saved).toBe(true);
    expect(api.updateChapter).toHaveBeenCalledWith('ch-produced', { text_content: 'Edited', base_revision: 'rev-7' });
    consoleErrorSpy.mockRestore();
  });

  it('sends a failed autosave again without another key press', async () => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() => useChapterText(draftChapter));
    await act(async () => {});
    vi.mocked(api.updateChapter).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    act(() => result.current.setText('Updated text'));
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(result.current.saveState).toBe('error');

    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(api.updateChapter).toHaveBeenCalledTimes(2);
    expect(api.updateChapter).toHaveBeenLastCalledWith('ch-1', { text_content: 'Updated text', base_revision: 'rev-1' });
    expect(result.current.saveState).toBe('saved');
    consoleErrorSpy.mockRestore();
  });

  // A stand-in for the server: it stores the text, and refuses a stale revision.
  const lostAnswerServer = (losing = 1) => {
    let stored: Chapter = { ...draftChapter, text_revision: 'rev-1' };
    let toLose = losing;
    vi.mocked(api.fetchChapter).mockImplementation(async () => stored);
    vi.mocked(api.updateChapter).mockImplementation(async (_id, data) => {
      if (data.base_revision !== stored.text_revision) throw Object.assign(new Error('stale'), { status: 409 });
      stored = { ...stored, text_content: data.text_content!, text_revision: `rev-${data.text_content}` };
      if (toLose > 0) {
        toLose -= 1;
        throw new TypeError('Failed to fetch');
      }
      return { status: 'ok', chapter: stored, lost_assignments_count: 0 };
    });
    return () => stored.text_content;
  };

  it.each([
    ['the same text', null],
    ['newer text', 'Edited more'],
  ])('is not a conflict when the failed autosave had landed, sending %s', async (_name, more) => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const storedText = lostAnswerServer();
    const { result } = renderHook(() => useChapterText(draftChapter));
    await act(async () => {});
    act(() => result.current.setText('Edited'));
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    if (more) act(() => result.current.setText(more));
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(result.current.conflict).toBe(false);
    expect(result.current.saveState).not.toBe('error');
    expect(result.current.hasTextChanges).toBe(false);
    expect(storedText()).toBe(more ?? 'Edited');
    consoleErrorSpy.mockRestore();
  });

  it('recovers from two lost answers in a row', async () => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const storedText = lostAnswerServer(2);
    const { result } = renderHook(() => useChapterText(draftChapter));
    await act(async () => {});
    act(() => result.current.setText('Edited'));
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    act(() => result.current.setText('Edited more'));
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(result.current.conflict).toBe(false);
    expect(result.current.hasTextChanges).toBe(false);
    expect(storedText()).toBe('Edited more');
    consoleErrorSpy.mockRestore();
  });

  it('does not send the edit by itself after Cancel', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useChapterText(draftChapter));
    await act(async () => {});
    act(() => result.current.setText('Updated text'));
    await act(async () => { await result.current.holdAutosave(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    act(() => result.current.releaseAutosave({ sendSoon: false }));
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(api.updateChapter).not.toHaveBeenCalled();
  });

  it('says nothing was lost when leaving after a failed autosave that had landed', async () => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const storedText = lostAnswerServer();
    const { result, unmount } = renderHook(() => useChapterText(draftChapter));
    await act(async () => {});
    act(() => result.current.setText('Edited'));
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    unmount();
    await act(async () => {});
    expect(emitToast).not.toHaveBeenCalled();
    expect(storedText()).toBe('Edited');
    consoleErrorSpy.mockRestore();
  });

  it('still reports a real conflict after a failed autosave', async () => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() => useChapterText(draftChapter));
    await act(async () => {});
    vi.mocked(api.updateChapter)
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(Object.assign(new Error('stale'), { status: 409 }));
    vi.mocked(api.fetchChapter).mockResolvedValue({ ...draftChapter, text_content: 'Someone else', text_revision: 'rev-9' });
    act(() => result.current.setText('Edited'));
    await act(async () => { await vi.advanceTimersByTimeAsync(3500); });
    expect(result.current.conflict).toBe(true);
    expect(result.current.text).toBe('Edited');
    consoleErrorSpy.mockRestore();
  });

  it('sends a held autosave after Play gives up, without another key press', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useChapterText(draftChapter));
    await act(async () => {});
    act(() => result.current.setText('Updated text'));
    await act(async () => { await result.current.holdAutosave(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(api.updateChapter).not.toHaveBeenCalled();
    act(() => result.current.releaseAutosave({ sendSoon: true }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(api.updateChapter).toHaveBeenCalledTimes(1);
  });

  it('sends the text on leaving when the last autosave failed', async () => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result, unmount } = renderHook(() => useChapterText(draftChapter));
    await act(async () => {});
    vi.mocked(api.updateChapter).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    act(() => result.current.setText('Edited'));
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    unmount();
    expect(api.updateChapter).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(api.updateChapter).toHaveBeenCalledTimes(2);
    consoleErrorSpy.mockRestore();
  });

  it('does not keep asking for a deleted chapter, or after leaving', async () => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(api.fetchChapter).mockRejectedValue(Object.assign(new Error('gone'), { status: 404 }));
    const deleted = renderHook(() => useChapterText(draftChapter));
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(api.fetchChapter).toHaveBeenCalledTimes(1);
    expect(deleted.result.current.waitingForServer).toBe(false);
    deleted.unmount();

    vi.mocked(api.fetchChapter).mockRejectedValue(new TypeError('Failed to fetch'));
    const left = renderHook(() => useChapterText(draftChapter));
    await act(async () => {});
    left.unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(api.fetchChapter).toHaveBeenCalledTimes(2);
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

describe('useChapterText while Cast paints are still saving', () => {
  // Refuses a save made from text it no longer holds, as the route does.
  let stored: Chapter;
  let revision: number;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    stored = draftChapter;
    revision = 0;
    vi.mocked(api.fetchChapter).mockImplementation(async () => stored);
    vi.mocked(api.updateChapter).mockImplementation(async (_id, data) => {
      if (data.base_revision !== stored.text_revision) throw Object.assign(new Error('stale'), { status: 409 });
      revision += 1;
      stored = { ...stored, text_content: data.text_content!, text_revision: `rev-${revision}` };
      return { status: 'ok', chapter: stored, lost_assignments_count: 0 };
    });
    // Paints that never finish.
    leftSaving('ch-1', new Promise(() => {}));
  });
  afterEach(() => vi.useRealTimers());

  const open = async () => {
    const hook = renderHook(() => useChapterText(stored));
    await act(async () => {});
    return hook;
  };
  const type = async (hook: Awaited<ReturnType<typeof open>>, text: string, pause = 0) => {
    act(() => { hook.result.current.setText(text); });
    await act(() => vi.advanceTimersByTimeAsync(pause));
  };
  const leave = async (hook: Awaited<ReturnType<typeof open>>) => {
    hook.unmount();
    await act(async () => {});
  };

  it('shows the typed text on coming back', async () => {
    const first = await open();
    await type(first, 'Typed');
    await leave(first);
    const back = await open();
    expect(back.result.current.text).toBe('Typed');
  });

  it.each(['pause', 'close'])('keeps what is typed after coming back: %s', async (how) => {
    const first = await open();
    await type(first, 'Typed');
    await leave(first);
    const back = await open();
    await type(back, 'Typed more', how === 'pause' ? 1600 : 0);
    if (how === 'close') await act(async () => { window.dispatchEvent(new Event('pagehide')); });
    expect(stored.text_content).toBe('Typed more');
    expect(back.result.current.saveState).not.toBe('conflict');
  });

  it('keeps an undo made after the autosave', async () => {
    const hook = await open();
    await type(hook, 'Typed', 1600);
    await type(hook, 'Original text');
    await leave(hook);
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(stored.text_content).toBe('Original text');
  });
});

describe('useChapterText when the server holds a blank chapter', () => {
  const blank = { ...draftChapter, text_content: '', char_count: 0, text_revision: 'rev-1' };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.mocked(api.updateChapter).mockResolvedValue({ status: 'ok', chapter: blank });
  });
  afterEach(() => vi.useRealTimers());

  it.each(['on the first visit', 'cleared in another tab since the last visit'])('shows it blank over an older list copy and saves nothing: %s', async (when) => {
    if (when !== 'on the first visit') {
      vi.mocked(api.fetchChapter).mockResolvedValueOnce(draftChapter);
      const first = renderHook(() => useChapterText(draftChapter));
      await act(async () => {});
      first.unmount();
    }
    vi.mocked(api.fetchChapter).mockResolvedValue(blank);
    const { result, unmount } = renderHook(() => useChapterText(draftChapter));
    await act(async () => {});
    expect(result.current.text).toBe('');
    await act(() => vi.advanceTimersByTimeAsync(2000));
    unmount();
    await act(async () => {});
    expect(api.updateChapter).not.toHaveBeenCalled();
  });

  it.each(['typed while it loads', 'from the new-chapter draft'])('keeps every letter %s', async (how) => {
    let load!: (chapter: Chapter) => void;
    vi.mocked(api.fetchChapter).mockReturnValue(new Promise((resolve) => { load = resolve; }));
    if (how !== 'typed while it loads') holdDraft(blank.id, 'Once upon');
    const { result } = renderHook(() => useChapterText({ ...blank, text_content: null } as never));
    if (how === 'typed while it loads') act(() => { result.current.setText('Once upon'); });
    await act(async () => { load(blank); });
    expect(result.current.text).toBe('Once upon');
  });
});
