import { selectActiveQueueCount } from '@/api/hydration';
import type { ProcessingQueueItem } from '@/types';

/**
 * Queue rows the user removed on the Queue page that are still in their undo
 * window.
 *
 * The Queue page hides a removed row at once and sends the cancel when the
 * undo window ends. The sidebar Queue item and its popover read the same live
 * queue, so without this shared set they kept showing the cancelled render as
 * running (and counting it) until the request went out and the render stopped.
 */

const EMPTY: ReadonlySet<string> = new Set();

let pending: ReadonlySet<string> = EMPTY;
const listeners = new Set<() => void>();

function publish(next: ReadonlySet<string>): void {
  pending = next;
  listeners.forEach((listener) => listener());
}

export function getPendingQueueRemovals(): ReadonlySet<string> {
  return pending;
}

export function subscribePendingQueueRemovals(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The Queue page's current hidden rows replace the set (Undo shows a row again). */
export function setPendingQueueRemovals(ids: ReadonlySet<string>): void {
  const same = ids.size === pending.size && [...ids].every((id) => pending.has(id));
  if (same) return;
  publish(ids.size ? new Set(ids) : EMPTY);
}

/** A removal that failed puts its row back everywhere. */
export function releasePendingQueueRemoval(id: string): void {
  if (!pending.has(id)) return;
  const next = new Set(pending);
  next.delete(id);
  publish(next.size ? next : EMPTY);
}

/** The queue and its active count as the shell shows them: rows being removed are gone. */
export function withoutPendingRemovals(
  queue: ProcessingQueueItem[],
  queueCount: number | undefined,
  removing: ReadonlySet<string>,
): { queue: ProcessingQueueItem[]; queueCount: number | undefined } {
  if (removing.size === 0 || !queue.some((item) => removing.has(item.id))) {
    return { queue, queueCount };
  }
  const visible = queue.filter((item) => !removing.has(item.id));
  return { queue: visible, queueCount: selectActiveQueueCount(visible) };
}
