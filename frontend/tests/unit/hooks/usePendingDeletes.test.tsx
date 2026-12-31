import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePendingDeletes } from '@/hooks/usePendingDeletes';
import { APP_TOAST_EVENT, TOAST_UNDO_MS } from '@/utils/toast';

describe('usePendingDeletes', () => {
  let toasts: any[];
  const onToast = (e: Event) => toasts.push((e as CustomEvent).detail);

  beforeEach(() => {
    toasts = [];
    window.addEventListener(APP_TOAST_EVENT, onToast);
    vi.useFakeTimers();
  });
  afterEach(() => {
    window.removeEventListener(APP_TOAST_EVENT, onToast);
    vi.useRealTimers();
  });

  it('hides the alsoHide keys together with the row, and Undo restores them all', () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => usePendingDeletes());
    act(() => result.current.schedule('speaker', { message: 'Deleted', failureMessage: 'Failed', run, alsoHide: ['v1', 'v2'] }));
    expect([...result.current.hiddenIds].sort()).toEqual(['speaker', 'v1', 'v2']);
    act(() => { toasts[0].action.onClick(); });
    expect(result.current.hiddenIds.size).toBe(0);
  });

  it('the delete has not been sent at 9 s, and goes out at 10 s', () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => usePendingDeletes());
    act(() => result.current.schedule('a', { message: 'Deleted A', failureMessage: 'Failed', run }));
    act(() => { vi.advanceTimersByTime(9000); });
    expect(run).not.toHaveBeenCalled();
    expect(result.current.hiddenIds.has('a')).toBe(true);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('a late Undo, after the request went out, does not bring the row back', async () => {
    let finish!: () => void;
    const run = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const { result } = renderHook(() => usePendingDeletes());
    act(() => result.current.schedule('a', { message: 'Deleted A', failureMessage: "Couldn't delete A", run }));
    const undo = toasts[0].action.onClick;

    act(() => { vi.advanceTimersByTime(TOAST_UNDO_MS); });
    expect(run).toHaveBeenCalledTimes(1);

    act(() => { undo(); });
    expect(result.current.hiddenIds.has('a')).toBe(true);

    await act(async () => { finish(); await Promise.resolve(); });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('says so with a red toast when a delete committed on leaving the page fails', async () => {
    const run = vi.fn().mockRejectedValue(new Error('refused'));
    const { result, unmount } = renderHook(() => usePendingDeletes());
    act(() => result.current.schedule('a', { message: 'Deleted A', failureMessage: "Couldn't delete A", run }));
    unmount();
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(run).toHaveBeenCalledTimes(1);
    const failure = toasts.find((t) => t.message === "Couldn't delete A");
    expect(failure?.tone).toBe('error');
  });

  it('runs a pending delete once when the page is left, not again from the timer', async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const { result, unmount } = renderHook(() => usePendingDeletes());
    act(() => result.current.schedule('a', { message: 'Deleted A', failureMessage: "Couldn't delete A", run }));
    unmount();
    act(() => { vi.advanceTimersByTime(TOAST_UNDO_MS * 2); });
    expect(run).toHaveBeenCalledTimes(1);
  });
});
