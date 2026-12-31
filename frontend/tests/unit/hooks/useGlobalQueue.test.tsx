import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useGlobalQueue } from '@/hooks/useGlobalQueue';
import { api } from '@/api';
import { APP_TOAST_EVENT } from '@/utils/toast';
import type { ProcessingQueueItem } from '@/types';
import {
  getPendingQueueRemovals,
  setPendingQueueRemovals,
  withoutPendingRemovals,
} from '@/store/queueRemovals';
import { progressNow, resetProgressClockForTests, setProgressPaused } from '@/components/progress/progressClock';

vi.mock('@/api', () => ({
  api: {
    reorderProcessingQueue: vi.fn().mockResolvedValue({}),
    removeProcessingQueue: vi.fn().mockResolvedValue({}),
    clearCompletedJobs: vi.fn().mockResolvedValue({}),
    clearProcessingQueue: vi.fn().mockResolvedValue({}),
    toggleQueuePause: vi.fn().mockResolvedValue({}),
    cancelChapterGeneration: vi.fn().mockResolvedValue({}),
  },
}));

// A stable empty-array reference for tests that don't care about queue
// contents. Passing a fresh `[]` literal straight into renderHook's render
// callback creates a new array on every render, which — combined with
// useGlobalQueue's `useEffect(() => setQueue(initialQueue), [initialQueue])`
// resync effect — retriggers the effect every render and deadlocks the test
// in an infinite render loop. Always pass a reference that's stable across
// re-renders (a module-level const, same as mockQueue below).
const EMPTY_QUEUE: ProcessingQueueItem[] = [];

describe('useGlobalQueue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setPendingQueueRemovals(new Set());
  });

  afterEach(() => {
    // Ensure fake timers are always restored to avoid cross-test leakage
    vi.useRealTimers();
  });

  const mockQueue: ProcessingQueueItem[] = [
    { id: 'job1', status: 'queued', chapter_title: 'Chapter 1' } as any,
    { id: 'job2', status: 'queued', chapter_title: 'Chapter 2' } as any,
  ];

  it('stops the progress clock on pause, and restarts it if the request fails', async () => {
    vi.useFakeTimers();
    resetProgressClockForTests();
    setProgressPaused(false);
    const { result } = renderHook(() => useGlobalQueue(EMPTY_QUEUE, false));

    await act(async () => { await result.current.handlePauseToggle(); });
    const held = progressNow();
    vi.advanceTimersByTime(10_000);
    expect(progressNow()).toBe(held);

    vi.mocked(api.toggleQueuePause).mockRejectedValueOnce(new Error('offline'));
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    await act(async () => { await result.current.handlePauseToggle(); });
    // The resume failed, so the queue is still paused.
    vi.advanceTimersByTime(10_000);
    expect(progressNow()).toBe(held);
    resetProgressClockForTests();
  });

  it('syncs with initialQueue updates when not dragging', () => {
    const { result, rerender } = renderHook(({ q }) => useGlobalQueue(q, false), {
      initialProps: { q: mockQueue }
    });

    const updatedQueue = [...mockQueue, { id: 'job3', status: 'queued' } as any];
    rerender({ q: updatedQueue });

    expect(result.current.queue).toEqual(updatedQueue);
  });

  it('suspends sync during drag', () => {
    vi.useFakeTimers();

    const { result, rerender } = renderHook(({ q }) => useGlobalQueue(q, false), {
        initialProps: { q: mockQueue }
    });

    act(() => {
        result.current.handleDragStart();
    });

    const updatedQueue = [...mockQueue, { id: 'job3', status: 'queued' } as any];
    rerender({ q: updatedQueue });

    // Should still be old queue because dragging
    expect(result.current.queue).toEqual(mockQueue);

    // Advance timers so drag ends
    act(() => {
        vi.advanceTimersByTime(11000);
    });

    // The drag-suspend guard only re-checks on the next incoming
    // initialQueue reference (mirrors the real sync hook delivering a new
    // merged array on its next poll tick) — so re-deliver the same queue
    // contents as a fresh reference now that dragging has ended.
    rerender({ q: [...updatedQueue] });

    expect(result.current.queue).toEqual(updatedQueue);
  });

  it('handles pause/resume toggle', async () => {
    const onRefresh = vi.fn();
    const { result } = renderHook(() => useGlobalQueue(EMPTY_QUEUE, false, onRefresh));

    await act(async () => {
      await result.current.handlePauseToggle();
    });

    expect(api.toggleQueuePause).toHaveBeenCalled();
    expect(result.current.localPaused).toBe(true);
    expect(onRefresh).toHaveBeenCalled();
  });

  it('handles reordering and commit', async () => {
    const onRefresh = vi.fn();
    const { result } = renderHook(() => useGlobalQueue(mockQueue, false, onRefresh));

    const newOrder = [mockQueue[1], mockQueue[0]];

    act(() => {
      result.current.handleDragStart();
      result.current.handleReorder(newOrder);
    });

    expect(result.current.queue).toEqual(newOrder);
    expect(api.reorderProcessingQueue).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.handleDragEnd();
    });

    expect(api.reorderProcessingQueue).toHaveBeenCalledWith(['job2', 'job1']);
    expect(onRefresh).toHaveBeenCalled();
  });

  it('keeps a waiting_for_resources job in one place when the queue is reordered', async () => {
    const onRefresh = vi.fn();
    const mixedQueue: ProcessingQueueItem[] = [
      { id: 'run1', status: 'running', chapter_title: 'Running' } as any,
      { id: 'job1', status: 'queued', chapter_title: 'Chapter 1' } as any,
      { id: 'wait1', status: 'waiting_for_resources', chapter_title: 'Chapter 2' } as any,
    ];
    const { result } = renderHook(() => useGlobalQueue(mixedQueue, false, onRefresh));

    act(() => {
      result.current.handleDragStart();
      result.current.handleReorder([mixedQueue[2], mixedQueue[1]]);
    });

    const ids = result.current.queue.map(q => q.id);
    expect(ids).toEqual(['run1', 'wait1', 'job1']);

    await act(async () => {
      await result.current.handleDragEnd();
    });

    expect(api.reorderProcessingQueue).toHaveBeenCalledWith(['wait1', 'job1']);
  });

  it('handles removal — defers the actual remove behind an undo toast', async () => {
    const onRefresh = vi.fn();
    const toastHandler = vi.fn();
    window.addEventListener(APP_TOAST_EVENT, toastHandler);

    const { result } = renderHook(() => useGlobalQueue(mockQueue, false, onRefresh));

    vi.useFakeTimers();
    act(() => {
      result.current.handleRemove('job1');
    });

    // Not removed yet — the request is deferred behind the toast's undo window.
    expect(api.removeProcessingQueue).not.toHaveBeenCalled();
    expect(toastHandler).toHaveBeenCalledTimes(1);
    const detail = (toastHandler.mock.calls[0][0] as CustomEvent).detail;
    expect(detail.message).toBe('Removed Chapter 1');
    // The row hides at once, not after the undo window.
    expect(result.current.queue.map(q => q.id)).toEqual(['job2']);
    expect(detail.action).toEqual({ label: 'Undo', onClick: expect.any(Function) });

    await act(async () => {
      vi.advanceTimersByTime(10000);
      await Promise.resolve();
    });
    vi.useRealTimers();

    expect(api.removeProcessingQueue).toHaveBeenCalledWith('job1');
    expect(onRefresh).toHaveBeenCalled();
    // The refresh has not landed (initialQueue still lists job1): the removed
    // row must not flash back when the undo window closes.
    expect(result.current.queue.map(q => q.id)).toEqual(['job2']);

    window.removeEventListener(APP_TOAST_EVENT, toastHandler);
  });

  it('cancels the deferred removal when Undo is clicked', async () => {
    const onRefresh = vi.fn();
    const toastHandler = vi.fn();
    window.addEventListener(APP_TOAST_EVENT, toastHandler);

    const { result } = renderHook(() => useGlobalQueue(mockQueue, false, onRefresh));

    vi.useFakeTimers();
    act(() => {
      result.current.handleRemove('job1');
    });

    const detail = (toastHandler.mock.calls[0][0] as CustomEvent).detail;
    act(() => {
      detail.action.onClick();
    });
    expect(result.current.queue.map(q => q.id)).toEqual(['job1', 'job2']);

    await act(async () => {
      vi.advanceTimersByTime(10000);
      await Promise.resolve();
    });
    vi.useRealTimers();

    expect(api.removeProcessingQueue).not.toHaveBeenCalled();
    expect(onRefresh).not.toHaveBeenCalled();

    window.removeEventListener(APP_TOAST_EVENT, toastHandler);
  });

  it('still removes the job when the page is left inside the undo window', async () => {
    const { result, unmount } = renderHook(() => useGlobalQueue(mockQueue, false));
    vi.useFakeTimers();
    act(() => { result.current.handleRemove('job1'); });
    expect(api.removeProcessingQueue).not.toHaveBeenCalled();
    unmount();
    await Promise.resolve();
    expect(api.removeProcessingQueue).toHaveBeenCalledWith('job1');
  });

  it('brings the row back with a red toast when the server refuses the remove', async () => {
    (api.removeProcessingQueue as any).mockRejectedValueOnce(new Error('nope'));
    const toastHandler = vi.fn();
    window.addEventListener(APP_TOAST_EVENT, toastHandler);
    const { result } = renderHook(() => useGlobalQueue(mockQueue, false));
    vi.useFakeTimers();
    act(() => { result.current.handleRemove('job1'); });
    await act(async () => {
      vi.advanceTimersByTime(10000);
      await Promise.resolve();
      await Promise.resolve();
    });
    vi.useRealTimers();
    expect(result.current.queue.map(q => q.id)).toEqual(['job1', 'job2']);
    const failure = (toastHandler.mock.calls[1][0] as CustomEvent).detail;
    expect(failure.message).toBe("Couldn't remove Chapter 1");
    expect(failure.tone).toBe('error');
    expect(failure.action.label).toBe('Try again');
    window.removeEventListener(APP_TOAST_EVENT, toastHandler);
  });

  // #564: the Queue page hid a removed row at once, but the sidebar Queue
  // count and the other queue views read the shared live queue and kept showing it
  // until the remove went out after the undo window. Rows still waiting to
  // start keep that undo window.
  describe('queued rows being removed leave every queue view at once', () => {
    const waiting: ProcessingQueueItem[] = [
      { id: 'job1', status: 'queued', chapter_id: 'c1', chapter_title: 'Chapter 1' } as any,
      { id: 'job2', status: 'queued', chapter_title: 'Chapter 2' } as any,
    ];

    it('takes a removed queued render out of the sidebar queue and count before the cancel is sent', () => {
      const { result } = renderHook(() => useGlobalQueue(waiting, false));
      vi.useFakeTimers();
      act(() => { result.current.handleRemove('job1'); });

      expect(api.cancelChapterGeneration).not.toHaveBeenCalled();
      const shell = withoutPendingRemovals(waiting, 2, getPendingQueueRemovals());
      expect(shell.queue.map(q => q.id)).toEqual(['job2']);
      expect(shell.queueCount).toBe(1);
    });

    it('puts the row back everywhere when the user clicks Undo', () => {
      const toastHandler = vi.fn();
      window.addEventListener(APP_TOAST_EVENT, toastHandler);
      const { result } = renderHook(() => useGlobalQueue(waiting, false));
      vi.useFakeTimers();
      act(() => { result.current.handleRemove('job1'); });

      act(() => { (toastHandler.mock.calls[0][0] as CustomEvent).detail.action.onClick(); });

      expect(getPendingQueueRemovals().has('job1')).toBe(false);
      window.removeEventListener(APP_TOAST_EVENT, toastHandler);
    });

    it('puts the row back everywhere when the server refuses the remove', async () => {
      (api.removeProcessingQueue as any).mockRejectedValueOnce(new Error('nope'));
      const { result } = renderHook(() => useGlobalQueue(waiting, false));
      vi.useFakeTimers();
      act(() => { result.current.handleRemove('job1'); });
      await act(async () => {
        vi.advanceTimersByTime(10000);
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(getPendingQueueRemovals().has('job1')).toBe(false);
    });
  });

  // A running render stops at once after a confirmation, with no undo
  // window: waiting 10 seconds kept rendering audio the user had stopped.
  describe('stopping a running render', () => {
    const running: ProcessingQueueItem[] = [
      { id: 'run1', status: 'running', chapter_id: 'c1', chapter_title: 'Chapter 1' } as any,
      { id: 'job2', status: 'queued', chapter_title: 'Chapter 2' } as any,
    ];

    it('asks first and sends nothing until the user confirms', () => {
      const toastHandler = vi.fn();
      window.addEventListener(APP_TOAST_EVENT, toastHandler);
      const { result } = renderHook(() => useGlobalQueue(running, false));

      act(() => { result.current.handleRemove('run1'); });

      expect(result.current.confirmConfig).toMatchObject({
        title: 'Stop Rendering?',
        confirmText: 'Stop Rendering',
        cancelText: 'Keep Rendering',
        isDestructive: true,
      });
      expect(result.current.confirmConfig?.message).toContain('Chapter 1');
      expect(api.cancelChapterGeneration).not.toHaveBeenCalled();
      expect(api.removeProcessingQueue).not.toHaveBeenCalled();
      expect(toastHandler).not.toHaveBeenCalled();
      expect(result.current.queue.map(q => q.id)).toEqual(['run1', 'job2']);
      window.removeEventListener(APP_TOAST_EVENT, toastHandler);
    });

    it('stops at once on confirm, with no Undo toast', async () => {
      const onRefresh = vi.fn();
      const toastHandler = vi.fn();
      window.addEventListener(APP_TOAST_EVENT, toastHandler);
      const { result } = renderHook(() => useGlobalQueue(running, false, onRefresh));
      act(() => { result.current.handleRemove('run1'); });

      await act(async () => { await result.current.confirmConfig?.onConfirm(); });

      expect(api.cancelChapterGeneration).toHaveBeenCalledWith('c1');
      expect(api.removeProcessingQueue).toHaveBeenCalledWith('run1');
      expect(onRefresh).toHaveBeenCalled();
      expect(result.current.queue.map(q => q.id)).toEqual(['job2']);
      expect(toastHandler).not.toHaveBeenCalled();
      window.removeEventListener(APP_TOAST_EVENT, toastHandler);
    });

    it('leaves the render alone when the user keeps it', () => {
      const { result } = renderHook(() => useGlobalQueue(running, false));
      act(() => { result.current.handleRemove('run1'); });
      act(() => { result.current.setConfirmConfig(null); });

      expect(api.cancelChapterGeneration).not.toHaveBeenCalled();
      expect(api.removeProcessingQueue).not.toHaveBeenCalled();
      expect(result.current.queue.map(q => q.id)).toEqual(['run1', 'job2']);
    });

    it('leaves the history row alone when the render ends while the dialog is open', async () => {
      const { result, rerender } = renderHook(({ q }) => useGlobalQueue(q, false), {
        initialProps: { q: running },
      });
      act(() => { result.current.handleRemove('run1'); });
      const finished = [{ ...running[0], status: 'done' } as any, running[1]];
      rerender({ q: finished });

      await act(async () => { await result.current.confirmConfig?.onConfirm(); });

      expect(api.cancelChapterGeneration).not.toHaveBeenCalled();
      expect(api.removeProcessingQueue).not.toHaveBeenCalled();
      expect(result.current.queue.map(q => q.id)).toEqual(['run1', 'job2']);
    });

    it('says so in a red toast when the stop is refused', async () => {
      (api.removeProcessingQueue as any).mockRejectedValueOnce(new Error('nope'));
      const toastHandler = vi.fn();
      window.addEventListener(APP_TOAST_EVENT, toastHandler);
      const { result } = renderHook(() => useGlobalQueue(running, false));
      act(() => { result.current.handleRemove('run1'); });

      await act(async () => { await result.current.confirmConfig?.onConfirm(); });

      const failure = (toastHandler.mock.calls[0][0] as CustomEvent).detail;
      expect(failure.message).toBe("Couldn't stop Chapter 1");
      expect(failure.tone).toBe('error');
      expect(failure.action.label).toBe('Try again');
      expect(result.current.queue.map(q => q.id)).toEqual(['run1', 'job2']);
      window.removeEventListener(APP_TOAST_EVENT, toastHandler);
    });
  });

  it('closes the Clear All dialog and shows a red toast when clearing fails', async () => {
    (api.clearProcessingQueue as any).mockRejectedValueOnce(new Error('nope'));
    const toastHandler = vi.fn();
    window.addEventListener(APP_TOAST_EVENT, toastHandler);
    const { result } = renderHook(() => useGlobalQueue(EMPTY_QUEUE, false));
    act(() => { result.current.handleClearAll(); });
    await act(async () => { await result.current.confirmConfig?.onConfirm(); });
    expect(result.current.confirmConfig).toBeNull();
    const detail = (toastHandler.mock.calls[0][0] as CustomEvent).detail;
    expect(detail.message).toBe("Couldn't clear the queue");
    expect(detail.tone).toBe('error');
    window.removeEventListener(APP_TOAST_EVENT, toastHandler);
  });

  it('handles clear all with confirmation', async () => {
    const { result } = renderHook(() => useGlobalQueue(EMPTY_QUEUE, false));

    act(() => {
      result.current.handleClearAll();
    });

    expect(result.current.confirmConfig).not.toBeNull();

    await act(async () => {
      await result.current.confirmConfig?.onConfirm();
    });

    expect(api.clearProcessingQueue).toHaveBeenCalled();
  });
});
