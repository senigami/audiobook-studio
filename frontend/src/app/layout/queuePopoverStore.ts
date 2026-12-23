/**
 * Open/closed state of the sidebar Queue popover.
 *
 * The popover belongs to the sidebar's Queue item, but pages can ask for it
 * too (Contents' "Queue remaining" opens it after enqueueing), so the state
 * lives here rather than inside NavRail.
 */

let open = false;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (open === next) return;
  open = next;
  listeners.forEach((listener) => listener());
}

export function getQueuePopoverOpen(): boolean {
  return open;
}

export function subscribeQueuePopover(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function openQueuePopover(): void {
  set(true);
}

export function closeQueuePopover(): void {
  set(false);
}

export function toggleQueuePopover(): void {
  set(!open);
}
