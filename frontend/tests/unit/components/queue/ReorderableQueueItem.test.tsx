import { render, screen, fireEvent } from '@testing-library/react';
import { Reorder } from 'framer-motion';
import { describe, expect, it, vi } from 'vitest';
import { ReorderableQueueItem } from '@/components/queue/ReorderableQueueItem';
import type { ProcessingQueueItem } from '@/types';

const makeJob = (status: ProcessingQueueItem['status']): ProcessingQueueItem => ({
  id: 'job-1',
  split_part: 0,
  status,
  created_at: 1,
  completed_at: null,
  chapter_title: 'Chapter One',
});

function renderRow(job: ProcessingQueueItem) {
  return render(
    <Reorder.Group axis="y" values={[job]} onReorder={() => {}}>
      <ReorderableQueueItem
        job={job}
        formatJobTitle={() => 'Chapter One'}
        handleRemove={vi.fn()}
        handleDragStart={vi.fn()}
        handleDragEnd={vi.fn()}
      />
    </Reorder.Group>,
  );
}

describe('ReorderableQueueItem', () => {
  it('shows "Waiting to start" for a parked job', () => {
    renderRow(makeJob('waiting_for_resources'));
    expect(screen.getByText('Waiting to start')).toBeInTheDocument();
  });

  it('shows no status line for an ordinary queued job', () => {
    renderRow(makeJob('queued'));
    expect(screen.queryByText('Waiting to start')).toBeNull();
  });

  it('moves with ArrowUp and ArrowDown on the focused handle', () => {
    const job = makeJob('queued');
    const onMove = vi.fn();
    render(
      <Reorder.Group axis="y" values={[job]} onReorder={() => {}}>
        <ReorderableQueueItem
          job={job}
          formatJobTitle={() => 'Chapter One'}
          handleRemove={vi.fn()}
          handleDragStart={vi.fn()}
          handleDragEnd={vi.fn()}
          onMove={onMove}
        />
      </Reorder.Group>,
    );
    const row = screen.getByRole('button', { name: 'Drag to reorder Chapter One' }).closest('li') as HTMLElement;
    fireEvent.keyDown(row, { key: 'ArrowUp', altKey: true });
    fireEvent.keyDown(row, { key: 'ArrowDown', altKey: true });
    fireEvent.keyDown(row, { key: 'ArrowDown' });
    fireEvent.keyDown(row, { key: 'Enter', altKey: true });
    expect(onMove.mock.calls).toEqual([['job-1', -1], ['job-1', 1]]);
  });
});
