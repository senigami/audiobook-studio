import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { useChapterScript } from '@/pages/ChapterEditor/components/DirectorsConsole/useChapterScript';
import { leftSaving } from '@/utils/paintsLeftSaving';

vi.mock('@/api', () => ({ api: { fetchScriptView: vi.fn().mockResolvedValue({ spans: [] }) } }));

describe('useChapterScript with Cast paints still saving', () => {
  it('reads the chapter once they are saved', async () => {
    let done!: () => void;
    leftSaving('c9', new Promise<void>((resolve) => { done = resolve; }));
    const { result } = renderHook(() => useChapterScript('c9'));
    await act(async () => {});
    expect(api.fetchScriptView).not.toHaveBeenCalled();
    await act(async () => { done(); });
    expect(result.current.script).toEqual({ spans: [] });
  });

  it('reads anyway after 10 seconds, and later reads do not wait again', async () => {
    vi.useFakeTimers();
    vi.mocked(api.fetchScriptView).mockClear();
    leftSaving('hung', new Promise(() => {}));
    const { result } = renderHook(() => useChapterScript('hung'));
    await act(() => vi.advanceTimersByTimeAsync(9_999));
    expect(api.fetchScriptView).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(api.fetchScriptView).toHaveBeenCalledTimes(1);
    await act(async () => { void result.current.reload(); });
    expect(api.fetchScriptView).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});

describe('useChapterScript while Studio is down', () => {
  it('reads again until the script loads, and stops after leaving', async () => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(api.fetchScriptView).mockClear().mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const { result, unmount } = renderHook(() => useChapterScript('c1'));
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(result.current.script).toEqual({ spans: [] });
    unmount();

    vi.mocked(api.fetchScriptView).mockClear().mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const left = renderHook(() => useChapterScript('c2'));
    await act(async () => {});
    left.unmount();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(api.fetchScriptView).toHaveBeenCalledTimes(1);
    consoleErrorSpy.mockRestore();
    vi.useRealTimers();
  });
});
