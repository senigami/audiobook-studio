/**
 * Open/closed state of the queue slide-out.
 *
 * The sidebar's Queue item, the phone navigation's Queue item and pages
 * ("Queue remaining" on Contents) all open it, so the state lives here
 * rather than in any one of them.
 */

let open = false;
let returnFocus: HTMLElement | null = null;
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

/**
 * Where focus goes when the slide-out closes, for an opener that loses focus
 * before the slide-out opens: "Queue Remaining" is disabled while it queues,
 * so the slide-out's focus trap finds <body> as the opener (#610). Pass null
 * to forget it (the queueing failed and the slide-out never opened).
 */
export function setQueueDrawerReturnFocus(el: HTMLElement | null): void {
  returnFocus = el;
}

/** The element set above, once: reading it clears it. */
export function takeQueueDrawerReturnFocus(): HTMLElement | null {
  const el = returnFocus;
  returnFocus = null;
  return el;
}

export function toggleQueueDrawer(): void {
  set(!open);
}
