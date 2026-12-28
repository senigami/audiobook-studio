/**
 * The clock every progress prediction reads: wall time minus time the queue
 * spent paused, so bars, countdowns and highlights hold while it is paused.
 * With no pause it is exactly the wall clock. No timers.
 */
import { useSyncExternalStore } from 'react';

interface PauseInterval {
  start: number;
  end: number | null;
  /** The page loaded into this pause, so the real start is not known. */
  unknownStart: boolean;
}

let intervals: PauseInterval[] = [];
let heardFromApp = false;
const listeners = new Set<() => void>();

const openInterval = () => {
  const last = intervals[intervals.length - 1];
  return last && last.end === null ? last : undefined;
};

export const setProgressPaused = (paused: boolean): void => {
  const open = openInterval();
  const first = !heardFromApp;
  heardFromApp = true;
  if (paused === !!open) return;
  if (open) open.end = Date.now();
  else intervals.push({ start: Date.now(), end: null, unknownStart: first });
  listeners.forEach((listener) => listener());
};

/**
 * Map a wall-clock time (a server timestamp, or a past tick) onto the progress
 * clock by taking out the pause time that preceded it.
 */
export const toProgressTime = (wallMs: number): number => {
  let at = wallMs;
  let paused = 0;
  for (const { start, end, unknownStart } of intervals) {
    // Anything older than a load into a pause reads as the load moment, so the
    // countdown keeps what the last frame said.
    if (unknownStart) at = Math.max(at, start);
    paused += Math.max(0, Math.min(end ?? at, at) - start);
  }
  return at - paused;
};

/** Constant while paused. */
export const progressNow = (): number => toProgressTime(Date.now());

/** A future time (seconds) computed at `computedAt`: shift it by the offset in force then. */
export const toProgressEnd = (endSeconds: number, computedAtSeconds: number | undefined): number => {
  const computedAtMs = computedAtSeconds !== undefined ? computedAtSeconds * 1000 : Date.now();
  return endSeconds + (toProgressTime(computedAtMs) - computedAtMs) / 1000;
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

const isPaused = () => !!openInterval();
// Stays true after the resume, so it changes (and rebuilds lanes) only once.
const isLoadedPaused = () => !!intervals[0]?.unknownStart;

export const useProgressPaused = () => ({
  paused: useSyncExternalStore(subscribe, isPaused),
  /** True when lanes built before the app reported the pause need rebuilding. */
  loadedPaused: useSyncExternalStore(subscribe, isLoadedPaused),
});

export const resetProgressClockForTests = (): void => {
  intervals = [];
  heardFromApp = false;
  listeners.forEach((listener) => listener());
};
