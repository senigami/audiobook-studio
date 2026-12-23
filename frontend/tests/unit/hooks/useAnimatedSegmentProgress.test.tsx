import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useAnimatedSegmentProgress } from '@/hooks/useAnimatedSegmentProgress';

type Entry = { phase: string; progress: number; eta_seconds: number | null };

// Moved from the chapter-render Playwright spec (W-PAR fan-out, H5): with the
// last frame held constant, each rendering segment's fill keeps advancing on
// its own lane every 250 ms tick instead of freezing until the next frame.
describe('useAnimatedSegmentProgress', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const frame = (): Record<string, Entry> => ({
    s1: { phase: 'rendering', progress: 0.4, eta_seconds: 12 },
    s3: { phase: 'rendering', progress: 0.2, eta_seconds: 20 },
  });

  it('advances each rendering segment on its own lane between frames, never past the raw floor backwards', () => {
    const map = frame();
    const { result } = renderHook(() => useAnimatedSegmentProgress(map));

    expect(result.current).toEqual({ s1: 0.4, s3: 0.2 });

    act(() => { vi.advanceTimersByTime(250); });
    const tick1 = result.current;
    expect(tick1.s1).toBeGreaterThan(0.4);
    expect(tick1.s3).toBeGreaterThan(0.2);

    act(() => { vi.advanceTimersByTime(250); });
    expect(result.current.s1).toBeGreaterThan(tick1.s1);
    expect(result.current.s3).toBeGreaterThan(tick1.s3);
  });

  it('holds at the anchor when there is no positive eta (no invented velocity)', () => {
    const map: Record<string, Entry> = { s1: { phase: 'rendering', progress: 0.4, eta_seconds: null } };
    const { result } = renderHook(() => useAnimatedSegmentProgress(map));

    act(() => { vi.advanceTimersByTime(1000); });
    expect(result.current).toEqual({ s1: 0.4 });
  });

  it('animates only rendering entries and drops a segment that leaves the map', () => {
    const initial: Record<string, Entry> = {
      s1: { phase: 'rendering', progress: 0.4, eta_seconds: 12 },
      s2: { phase: 'preparing', progress: 0.1, eta_seconds: 5 },
    };
    const { result, rerender } = renderHook(
      ({ map }: { map: Record<string, Entry> }) => useAnimatedSegmentProgress(map),
      { initialProps: { map: initial } },
    );
    expect(Object.keys(result.current)).toEqual(['s1']);

    rerender({ map: { s3: { phase: 'rendering', progress: 0.1, eta_seconds: 10 } } });
    expect(Object.keys(result.current)).toEqual(['s3']);
  });
});
