/**
 * Asks the app shell to reload its shared data (/api/home: voices, voice
 * profiles, engines, settings). A screen that creates a voice deep inside a
 * book view calls this so every voice list shows the new voice without a
 * page reload; the shell owns the fetch, so nothing is passed back.
 */
const listeners = new Set<() => void>();

export function requestHomeDataRefresh(): void {
  listeners.forEach((listener) => listener());
}

export function onHomeDataRefreshRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
