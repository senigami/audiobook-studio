import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProcessingQueueItem } from '@/types';
import { setPendingQueueRemovals } from '@/store/queueRemovals';

const navRailProps = vi.fn();
const mobileNavProps = vi.fn();

vi.mock('@/app/layout/NavRail', () => ({
  NavRail: (props: { queueCount?: number; queue?: ProcessingQueueItem[] }) => {
    navRailProps(props);
    return null;
  },
}));
vi.mock('@/app/layout/MobileNavDrawer', () => ({
  MobileNavDrawer: (props: { queueCount?: number }) => {
    mobileNavProps(props);
    return null;
  },
}));
vi.mock('@/app/layout/TopBar', () => ({ TopBar: () => null }));
vi.mock('@/app/layout/PlayerBar', () => ({ PlayerBar: () => null }));

import { AppShell } from '@/app/layout/AppShell';

const queue = [
  { id: 'job1', status: 'running', chapter_title: 'Chapter 1' },
  { id: 'job2', status: 'queued', chapter_title: 'Chapter 2' },
] as ProcessingQueueItem[];

// #564: a render removed on the Queue page left that page at once but stayed
// in the sidebar Queue count and popover until the cancel was sent.
describe('AppShell queue while a row is being removed', () => {
  afterEach(() => {
    setPendingQueueRemovals(new Set());
    navRailProps.mockClear();
    mobileNavProps.mockClear();
  });

  it('drops the row from the sidebar queue, its count and the phone menu count', () => {
    render(<AppShell queue={queue} queueCount={2}><div /></AppShell>);
    expect(navRailProps.mock.lastCall?.[0].queueCount).toBe(2);

    act(() => setPendingQueueRemovals(new Set(['job1'])));

    const props = navRailProps.mock.lastCall?.[0];
    expect(props.queue.map((item: ProcessingQueueItem) => item.id)).toEqual(['job2']);
    expect(props.queueCount).toBe(1);
    expect(mobileNavProps.mock.lastCall?.[0].queueCount).toBe(1);
  });
});
