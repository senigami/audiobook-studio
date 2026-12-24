/**
 * Open/closed state of the queue slide-out.
 *
 * The sidebar's Queue item, the phone navigation's Queue item and pages
 * ("Queue remaining" on Contents) all open it, so the state lives here
 * rather than in any one of them.
 */

let open = false;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (open === next) return;
  open = next;
  listeners.forEach((listener) => listener());
}

export function getQueueDrawerOpen(): boolean {
  return open;
}

export function subscribeQueueDrawer(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function openQueueDrawer(): void {
  set(true);
}

export function closeQueueDrawer(): void {
  set(false);
}

export function toggleQueueDrawer(): void {
  set(!open);
}
