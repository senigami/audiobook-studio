import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ProcessingQueueItem } from '@/types';
import { AppShell } from '@/app/layout/AppShell';
import { closeQueueDrawer } from '@/app/queueDrawerStore';
import { resetRecentBooksCacheForTests } from '@/app/layout/recentBooks';
import { setPendingQueueRemovals } from '@/store/queueRemovals';

const queue = [
  { id: 'job1', status: 'running', chapter_title: 'Chapter 1', progress: 0.2 },
  { id: 'job2', status: 'queued', chapter_title: 'Chapter 2' },
] as ProcessingQueueItem[];

// A render removed on the Queue page left that page at once but stayed in the
// sidebar Queue count and the queue slide-out until the cancel was sent.
describe('AppShell queue while a row is being removed', () => {
  beforeEach(() => {
    localStorage.clear();
    resetRecentBooksCacheForTests();
    closeQueueDrawer();
  });

  afterEach(() => {
    act(() => {
      setPendingQueueRemovals(new Set());
      closeQueueDrawer();
    });
    localStorage.clear();
  });

  it('drops the row from the sidebar Queue count and the slide-out', async () => {
    render(
      <MemoryRouter initialEntries={['/library']}>
        <AppShell queue={queue} queueCount={2}><div /></AppShell>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Queue, 2 active' }));
    const drawer = await screen.findByRole('dialog', { name: 'Queue' });
    expect(within(drawer).getByText('Chapter 1')).toBeTruthy();

    act(() => setPendingQueueRemovals(new Set(['job1'])));

    expect(screen.getByRole('button', { name: 'Queue, 1 active' })).toBeTruthy();
    expect(within(drawer).queryByText('Chapter 1')).toBeNull();
    expect(within(drawer).getByText('Chapter 2')).toBeTruthy();
  });

  it('shows the row again when the removal is undone', () => {
    render(
      <MemoryRouter initialEntries={['/library']}>
        <AppShell queue={queue} queueCount={2}><div /></AppShell>
      </MemoryRouter>,
    );
    act(() => setPendingQueueRemovals(new Set(['job1'])));
    expect(screen.getByRole('button', { name: 'Queue, 1 active' })).toBeTruthy();

    act(() => setPendingQueueRemovals(new Set()));

    expect(screen.getByRole('button', { name: 'Queue, 2 active' })).toBeTruthy();
  });
});
