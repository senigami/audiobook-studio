import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PredictiveProgressBar } from '@/components/progress/PredictiveProgressBar/PredictiveProgressBar';
import {
  progressNow,
  resetProgressClockForTests,
  setProgressPaused,
  toProgressTime,
} from '@/components/progress/progressClock';
import { QueueStats } from '@/components/queue/QueueStats';
import { resetUseNowForTests } from '@/hooks/useNow';
import { useAnimatedSegmentProgress } from '@/hooks/useAnimatedSegmentProgress';
import { advanceInTicks, parseTime, readPercent } from '@tests/helpers/PredictiveProgressBarTestHelpers';

const START_MS = 1_000_000;
const START_S = START_MS / 1000;

const remaining = () => parseTime(screen.getByText(/ETA:/).textContent);
const pause = (value: boolean) => act(() => { setProgressPaused(value); });

const bar = (props: Partial<React.ComponentProps<typeof PredictiveProgressBar>> = {}) => (
  <PredictiveProgressBar
    progress={0.2}
    etaSeconds={100}
    etaBasis="remaining_from_update"
    updatedAt={START_S}
    status="running"
    {...props}
  />
);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START_MS);
  resetProgressClockForTests();
});

afterEach(() => {
  resetProgressClockForTests();
  vi.useRealTimers();
});

describe('progress clock', () => {
  it('is the wall clock until a pause, holds during it and resumes where it stopped', () => {
    expect(progressNow()).toBe(START_MS);
    setProgressPaused(false);
    vi.advanceTimersByTime(5_000);
    expect(progressNow()).toBe(Date.now());

    setProgressPaused(true);
    vi.advanceTimersByTime(60_000);
    expect(progressNow()).toBe(START_MS + 5_000);
    // A server timestamp inside the pause reads as the pause start.
    expect(toProgressTime(START_MS + 30_000)).toBe(START_MS + 5_000);

    setProgressPaused(false);
    vi.advanceTimersByTime(1_000);
    expect(progressNow()).toBe(START_MS + 6_000);
    expect(toProgressTime(START_MS + 2_000)).toBe(START_MS + 2_000);
  });
});

describe('progress bar while the queue is paused', () => {
  it('holds bar and countdown, then continues from the same values', () => {
    pause(false);
    render(bar());
    advanceInTicks(10_000);
    pause(true);
    advanceInTicks(250);
    const held = { percent: readPercent(), eta: remaining() };

    advanceInTicks(60_000);
    expect({ percent: readPercent(), eta: remaining() }).toEqual(held);

    pause(false);
    advanceInTicks(250);
    expect(Math.abs(remaining() - held.eta)).toBeLessThanOrEqual(1);
    advanceInTicks(10_000);
    expect(remaining()).toBeLessThan(held.eta);
    expect(remaining()).toBeGreaterThan(held.eta - 13);
    expect(readPercent()).toBeGreaterThan(held.percent);
  });

  it('shows the last frame\'s remaining time when the page loads into a pause', () => {
    // The frame is ten minutes old, and the bar mounts before the app has
    // reported the pause.
    render(bar({ updatedAt: START_S - 600, estimatedEndAt: START_S - 500, etaBasis: 'total_from_start' }));
    pause(true);
    advanceInTicks(30_000);
    expect(remaining()).toBe(100);
    expect(readPercent()).toBe(20);
  });

  it('shows a frame that lands during the pause at once, and never moves back', () => {
    pause(false);
    const { rerender } = render(bar());
    advanceInTicks(10_000);
    pause(true);
    advanceInTicks(5_000);
    const held = readPercent();

    rerender(bar({ progress: 0.6, etaSeconds: 40, updatedAt: Date.now() / 1000 }));
    expect(readPercent()).toBe(60);
    expect(remaining()).toBe(40);

    rerender(bar({ progress: held / 100 - 0.1, etaSeconds: 50, updatedAt: Date.now() / 1000 + 1 }));
    expect(readPercent()).toBe(60);
  });

  it('completes the done transition for a job that ends during the pause', () => {
    pause(false);
    const onDisplayProgress = vi.fn();
    const { rerender } = render(bar({ onDisplayProgress }));
    advanceInTicks(10_000);
    pause(true);
    rerender(bar({ onDisplayProgress, status: 'done', progress: 1 }));
    advanceInTicks(1_000);
    expect(onDisplayProgress).toHaveBeenLastCalledWith(1);
    expect(screen.getByText('Complete')).toBeInTheDocument();
  });
});

describe('queue total countdown while the queue is paused', () => {
  it('holds the remaining time', () => {
    resetUseNowForTests();
    pause(false);
    render(
      <QueueStats
        queue={[{ id: 'j1', status: 'running' } as any]}
        jobs={{ j1: { id: 'j1', progress: 0.2, started_at: START_S, eta_seconds: 600 } as any }}
      />,
    );
    pause(true);
    advanceInTicks(300_000, 1_000);
    expect(screen.getByText('10m remaining')).toBeInTheDocument();
  });
});

describe('segment highlight while the queue is paused', () => {
  it('holds each lane and resumes from the held value', () => {
    pause(false);
    const map = { s1: { phase: 'rendering', progress: 0.4, eta_seconds: 12 } };
    const { result } = renderHook(() => useAnimatedSegmentProgress(map));
    advanceInTicks(3_000);
    pause(true);
    advanceInTicks(250);
    const held = result.current.s1;
    expect(held).toBeGreaterThan(0.4);

    advanceInTicks(60_000);
    expect(result.current.s1).toBe(held);

    pause(false);
    advanceInTicks(500);
    expect(result.current.s1).toBeGreaterThan(held);
    expect(result.current.s1).toBeLessThan(held + 0.05);
  });
});
