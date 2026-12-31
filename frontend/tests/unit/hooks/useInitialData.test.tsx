import { renderHook, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useInitialData } from '@/hooks/useInitialData';
import { requestHomeDataRefresh } from '@/utils/homeDataRefresh';

describe('useInitialData', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = vi.fn();
  });

  afterEach(() => {
    // Ensure fake timers are always restored to avoid cross-test leakage
    vi.useRealTimers();
  });

  it('fetches initial data on mount', async () => {
    const mockData = { projects: [], recent_jobs: [] };
    (global.fetch as any).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockData),
    });

    const { result } = renderHook(() => useInitialData());

    expect(result.current.loading).toBe(true);

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.data).toEqual(mockData);
    expect(global.fetch).toHaveBeenCalledWith('/api/home', { cache: 'no-store' });
  });

  // F15 — a rejected fetch must surface a retryable error, not just an
  // infinite silent spinner.
  it('surfaces an error state when the fetch rejects (F15)', async () => {
    (global.fetch as any).mockRejectedValue(new Error('Fetch failed'));

    const { result } = renderHook(() => useInitialData());

    await waitFor(() => {
      expect(result.current.error).toBeTruthy();
    });
  });

  it('clears the error state once a retry succeeds (F15)', async () => {
    vi.useFakeTimers();

    (global.fetch as any)
      .mockRejectedValueOnce(new Error('Fetch failed'))
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ system_info: { startup_ready: true } }),
      });

    const { result } = renderHook(() => useInitialData());

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.error).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });

    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  // F15 follow-up (code review) — an HTTP error response (e.g. a 500) is valid,
  // parseable JSON/HTML, not a network rejection. Without a res.ok check it was
  // silently treated as a successful payload.
  it('surfaces an error for a non-ok HTTP response instead of treating the body as data', async () => {
    (global.fetch as any).mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.resolve({ detail: 'internal error' }),
    });

    const { result } = renderHook(() => useInitialData());

    await waitFor(() => {
      expect(result.current.error).toBeTruthy();
    });
    expect(result.current.data).toBeNull();
  });

  it('allows refetching data', async () => {
    vi.useFakeTimers();

    const mockData1 = { system_info: { startup_ready: true }, version: '1' };
    const mockData2 = { system_info: { startup_ready: true }, version: '2' };

    (global.fetch as any)
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockData1),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockData2),
      });

    const { result } = renderHook(() => useInitialData());

    // Flush microtasks so the initial fetch (called directly, not via timer) resolves
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.data).toEqual(mockData1);

    // Call refetch — schedules the debounce timer
    act(() => {
      result.current.refetch();
    });

    // Advance past the debounce window and flush Promises
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(result.current.data).toEqual(mockData2);
  });

  it('keeps loading until startup is ready', async () => {
    vi.useFakeTimers();

    const pendingData = { system_info: { startup_ready: false } };
    const readyData = { system_info: { startup_ready: true } };
    (global.fetch as any)
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(pendingData),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(readyData),
      });

    const { result } = renderHook(() => useInitialData());

    // Flush the initial fetchHome call (direct, not via timer)
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(result.current.loading).toBe(true);

    // Advance past the STARTUP_RETRY_MS timer and flush
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });

    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toEqual(readyData);
  });

  // P9 — rapid refetch calls coalesce to a single fetch (debounce)
  it('coalesces multiple rapid refetch calls into a single fetch (P9 debounce)', async () => {
    vi.useFakeTimers();

    const mockData = { system_info: { startup_ready: true } };
    const mockData2 = { system_info: { startup_ready: true }, version: 2 };

    (global.fetch as any).mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockData),
    });

    const { result } = renderHook(() => useInitialData());

    // Let the initial fetch complete (direct call, not via timer)
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.loading).toBe(false);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    // Queue the mock for the coalesced refetch
    (global.fetch as any).mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockData2),
    });

    // Fire three rapid refetch calls — all within the debounce window
    act(() => {
      result.current.refetch();
      result.current.refetch();
      result.current.refetch();
    });

    // Advance past the debounce window and flush Promises
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });

    // Only one additional fetch should have fired despite three calls
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('reloads when another screen asks for a refresh (a voice created in Add voice)', async () => {
    (global.fetch as any).mockResolvedValue({ ok: true, json: () => Promise.resolve({ speakers: [] }) });
    const { result } = renderHook(() => useInitialData());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(global.fetch).toHaveBeenCalledTimes(1);

    (global.fetch as any).mockResolvedValue({ ok: true, json: () => Promise.resolve({ speakers: [{ id: 'new' }] }) });
    act(() => requestHomeDataRefresh());
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.data).toEqual({ speakers: [{ id: 'new' }] }));
  });

  it('ignores a response older than the newest request', async () => {
    const pending: Array<(paused: boolean) => void> = [];
    (global.fetch as any).mockImplementation(() => new Promise((resolve) => {
      pending.push((paused) => resolve({ ok: true, json: () => Promise.resolve({ paused }) }));
    }));
    vi.useFakeTimers();
    const { result } = renderHook(() => useInitialData());

    await act(async () => {
      result.current.refetch();
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(pending).toHaveLength(2);

    await act(async () => { pending[1](true); });
    await act(async () => { pending[0](false); });

    expect(result.current.data).toEqual({ paused: true });
  });

  it.each([
    ['still starting', { ok: true, json: () => Promise.resolve({ system_info: { startup_ready: false } }) }, false],
    ['failing', { ok: false, status: 503, json: () => Promise.resolve({}) }, true],
  ])('recovers by itself when a restarted server is %s', async (_name, busy, covered) => {
    vi.useFakeTimers();
    const ready = (paused: boolean) => ({
      ok: true, json: () => Promise.resolve({ paused, system_info: { startup_ready: true } }),
    });
    (global.fetch as any)
      .mockResolvedValueOnce(ready(false))
      .mockResolvedValueOnce(busy)
      .mockResolvedValue(ready(true));
    const { result } = renderHook(() => useInitialData());
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.loading).toBe(false);

    act(() => result.current.refetch());
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(result.current.loading).toBe(covered);

    await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    expect(result.current.loading).toBe(false);
    expect(result.current.data?.paused).toBe(true);
    expect(result.current.error).toBeNull();

    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(global.fetch).toHaveBeenCalledTimes(3);
  });

  describe('while the engines are down on a page that already loaded', () => {
    const home = (engines: string[], info = {}) => ({
      ok: true,
      json: () => Promise.resolve({ engines: engines.map((engine_id) => ({ engine_id })), system_info: { startup_ready: true, ...info } }),
    });
    const loaded = async () => {
      vi.useFakeTimers();
      vi.mocked(global.fetch).mockResolvedValueOnce(home(['alpha']) as never);
      const view = renderHook(() => useInitialData());
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      return view;
    };

    it('keeps showing the engines while they restart, then takes the fresh list', async () => {
      const { result } = await loaded();
      vi.mocked(global.fetch).mockResolvedValueOnce(home([], { engines_restarting: true }) as never);
      vi.mocked(global.fetch).mockResolvedValue(home(['alpha', 'beta']) as never);
      await act(async () => { result.current.refetch(); await vi.advanceTimersByTimeAsync(300); });
      expect(result.current.data?.engines.map((e) => e.engine_id)).toEqual(['alpha']);
      expect(result.current.loading).toBe(false);
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(result.current.data?.engines.map((e) => e.engine_id)).toEqual(['alpha', 'beta']);
    });

    it('shows the empty list once the restarts have given up', async () => {
      const { result } = await loaded();
      vi.mocked(global.fetch).mockResolvedValue(home([], { startup_ready: false, engines_restarting: false }) as never);
      await act(async () => { result.current.refetch(); await vi.advanceTimersByTimeAsync(300); });
      expect(result.current.data?.engines).toEqual([]);
    });

    it('asks less and less often, at most every 30 seconds (#676)', async () => {
      const { result } = await loaded();
      vi.mocked(global.fetch).mockResolvedValue(home([], { startup_ready: false }) as never);
      await act(async () => { result.current.refetch(); await vi.advanceTimersByTimeAsync(300); });
      const before = vi.mocked(global.fetch).mock.calls.length;
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      // 1 + 2 + 4 + 8 + 16 = 31 s, then 30 s apart.
      expect(vi.mocked(global.fetch).mock.calls.length - before).toBe(5);
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(vi.mocked(global.fetch).mock.calls.length - before).toBe(7);
    });
  });
});
