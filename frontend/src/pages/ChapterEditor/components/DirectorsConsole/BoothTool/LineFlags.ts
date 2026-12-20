import { useSyncExternalStore } from 'react';

/**
 * Session-only margin pins for Listen: a pin marks a line to come back to.
 * Kept in module memory on purpose, never in localStorage or on the server,
 * so pins survive switching modes (the tool body unmounts) but are gone after
 * a reload. Notes that should last belong in the annotations store instead.
 */
const flagsByChapter = new Map<string, ReadonlySet<string>>();
const listeners = new Set<() => void>();
const EMPTY: ReadonlySet<string> = new Set();

function emit(): void {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getFlaggedSegments(chapterId: string): ReadonlySet<string> {
  return flagsByChapter.get(chapterId) ?? EMPTY;
}

export function toggleFlag(chapterId: string, segmentId: string): void {
  const next = new Set(getFlaggedSegments(chapterId));
  if (next.has(segmentId)) next.delete(segmentId);
  else next.add(segmentId);
  flagsByChapter.set(chapterId, next);
  emit();
}

export function clearFlagsForChapter(chapterId: string): void {
  if (!flagsByChapter.has(chapterId)) return;
  flagsByChapter.delete(chapterId);
  emit();
}

/** Clears every chapter's pins; tests only. */
export function resetLineFlagsForTests(): void {
  flagsByChapter.clear();
  emit();
}

export function useFlaggedSegments(chapterId: string): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => getFlaggedSegments(chapterId));
}
