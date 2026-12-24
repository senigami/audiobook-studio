import { afterEach, describe, expect, it } from 'vitest';
import {
  getPendingQueueRemovals,
  releasePendingQueueRemoval,
  setPendingQueueRemovals,
} from '@/store/queueRemovals';

// The Queue page and the queue slide-out each hide the rows they are
// removing. One publishing its (often empty) set must not wipe the other's.
describe('pending queue removals from more than one queue view', () => {
  afterEach(() => {
    setPendingQueueRemovals(new Set());
    setPendingQueueRemovals(new Set(), 'queue-slide-out');
  });

  it('shows the union of every view, and one view clearing keeps the others', () => {
    setPendingQueueRemovals(new Set(['a']));
    setPendingQueueRemovals(new Set(), 'queue-slide-out');
    expect([...getPendingQueueRemovals()]).toEqual(['a']);

    setPendingQueueRemovals(new Set(['b']), 'queue-slide-out');
    expect([...getPendingQueueRemovals()].sort()).toEqual(['a', 'b']);

    setPendingQueueRemovals(new Set());
    expect([...getPendingQueueRemovals()]).toEqual(['b']);
  });

  it('a failed removal puts its row back whichever view hid it', () => {
    setPendingQueueRemovals(new Set(['a']));
    setPendingQueueRemovals(new Set(['a', 'b']), 'queue-slide-out');

    releasePendingQueueRemoval('a');

    expect([...getPendingQueueRemovals()]).toEqual(['b']);
  });

  it('keeps the same set when nothing changed, so the shell does not re-render', () => {
    setPendingQueueRemovals(new Set(['a']));
    const before = getPendingQueueRemovals();
    setPendingQueueRemovals(new Set(), 'queue-slide-out');
    expect(getPendingQueueRemovals()).toBe(before);
  });
});
