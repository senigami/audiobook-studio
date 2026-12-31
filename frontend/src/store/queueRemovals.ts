import { selectActiveQueueCount } from '@/api/hydration';
import type { ProcessingQueueItem } from '@/types';

/**
 * Queue rows the user removed that are still in their undo window.
 *
 * A queue view (the Queue page, the queue slide-out) hides a removed row at
 * once and sends the cancel when the undo window ends. The sidebar Queue
 * count and the other view read the same live queue, so without this shared
 * set they kept showing the cancelled render as running (and counting it)
 * until the request went out and the render stopped.
 *
 * Each view publishes its own rows under its own owner key and the shell
 * reads the union, so one view opening never wipes the other's removals.
 */

const EMPTY: ReadonlySet<string> = new Set();

/** The owner key of the Queue page's rows; the default. */
export const QUEUE_PAGE_REMOVALS = 'queue-page';

const byOwner = new Map<string, ReadonlySet<string>>();
let pending: ReadonlySet<string> = EMPTY;
const listeners = new Set<() => void>();

function sameIds(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id));
}

function publish(): void {
  const union = new Set<string>();
  byOwner.forEach((ids) => ids.forEach((id) => union.add(id)));
  if (sameIds(union, pending)) return;
  pending = union.size ? union : EMPTY;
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

/** One view's current hidden rows replace that view's set (Undo shows a row again). */
export function setPendingQueueRemovals(ids: ReadonlySet<string>, owner: string = QUEUE_PAGE_REMOVALS): void {
  const current = byOwner.get(owner) ?? EMPTY;
  if (sameIds(ids, current)) return;
  if (ids.size) byOwner.set(owner, new Set(ids));
  else byOwner.delete(owner);
  publish();
}

/** A removal that failed puts its row back everywhere. */
export function releasePendingQueueRemoval(id: string): void {
  let changed = false;
  byOwner.forEach((ids, owner) => {
    if (!ids.has(id)) return;
    const next = new Set(ids);
    next.delete(id);
    if (next.size) byOwner.set(owner, next);
    else byOwner.delete(owner);
    changed = true;
  });
  if (changed) publish();
}

const senders = new Set<() => Promise<unknown>>();

/** A queue view registers how to send its waiting removals now. Returns the unregister. */
export function registerRemovalSender(send: () => Promise<unknown>): () => void {
  senders.add(send);
  return () => { senders.delete(send); };
}

/**
 * Sends every removal still in its undo window, for an action that needs the
 * server to know about it ("Queue Remaining"). Returns the ids that were waiting.
 */
export async function sendPendingQueueRemovals(): Promise<ReadonlySet<string>> {
  const waiting = new Set(pending);
  if (waiting.size) await Promise.all([...senders].map((send) => send()));
  return waiting;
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
