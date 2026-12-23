import { useRef } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueuePopover } from '@/app/layout/QueuePopover';
import type { Job, ProcessingQueueItem } from '@/types';
import { api } from '@/api';
import {
  rememberProgress,
  resetPredictiveProgressMemory,
} from '@/components/progress/PredictiveProgressBar/progressMemory';

vi.mock('@/api', () => ({ api: { toggleQueuePause: vi.fn() } }));

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="pathname">{location.pathname}</div>;
}

const nowSeconds = () => Date.now() / 1000;

const row = (overrides: Partial<ProcessingQueueItem>): ProcessingQueueItem => ({
  id: 'j1',
  split_part: 0,
  status: 'queued',
  created_at: nowSeconds(),
  completed_at: null,
  chapter_title: 'The Hill Above Town',
  project_name: 'The Lantern on Briar Hill',
  ...overrides,
});

function Harness(props: { queue: ProcessingQueueItem[]; jobs?: Record<string, Job>; paused?: boolean; onClose?: () => void; onRefresh?: () => void }) {
  const anchorRef = useRef<HTMLButtonElement>(null);
  return (
    <MemoryRouter initialEntries={['/library']}>
      <LocationProbe />
      <button ref={anchorRef} type="button">Anchor</button>
      <QueuePopover
        open
        onClose={props.onClose ?? vi.fn()}
        anchorRef={anchorRef}
        queue={props.queue}
        jobs={props.jobs}
        paused={props.paused ?? false}
        onRefresh={props.onRefresh}
      />
    </MemoryRouter>
  );
}

describe('QueuePopover', () => {
  beforeEach(() => {
    vi.mocked(api.toggleQueuePause).mockReset();
    resetPredictiveProgressMemory();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('shows the rendering job with its reported progress and how many wait behind it', () => {
    render(
      <Harness
        queue={[
          row({ id: 'j1', status: 'running', progress: 0.33 }),
          row({ id: 'j2', status: 'queued', chapter_title: 'The Lantern\u2019s Secret' }),
        ]}
      />,
    );

    expect(screen.getByRole('dialog', { name: 'Queue' })).toBeTruthy();
    expect(screen.getByText('The Hill Above Town')).toBeTruthy();
    expect(screen.getByText('Rendering, 33%')).toBeTruthy();
    const bar = screen.getByRole('progressbar', { name: 'The Hill Above Town progress' });
    expect(bar).toHaveAttribute('value', '0.33');
    expect(screen.getByText('1 more waiting')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy();
  });

  // #563: the popover mounts fresh on every open. Reopened mid-render it must show
  // the progress it last showed, not 0 until the next update arrives.
  it('reopened mid-render, shows the last known progress instead of starting at 0', () => {
    const first = render(<Harness queue={[row({ status: 'running', progress: 0.4, started_at: 100 })]} />);
    expect(screen.getByText('Rendering, 40%')).toBeTruthy();
    first.unmount();

    render(<Harness queue={[row({ status: 'running', progress: 0, started_at: 100 })]} />);

    expect(screen.getByText('Rendering, 40%')).toBeTruthy();
    expect(screen.getByRole('progressbar')).toHaveAttribute('value', '0.4');
  });

  it('opens at the progress the Queue page bar already showed for the same run', () => {
    rememberProgress('j1:100', 0.35);

    render(<Harness queue={[row({ status: 'running', progress: 0, started_at: 100 })]} />);

    expect(screen.getByText('Rendering, 35%')).toBeTruthy();
  });

  it('never lets a stale lower copy in the jobs store pull the bar back', () => {
    render(
      <Harness
        queue={[row({ status: 'running', progress: 0.5, started_at: 100 })]}
        jobs={{ j1: { id: 'j1', status: 'running', progress: 0, started_at: 100 } as Job }}
      />,
    );

    expect(screen.getByText('Rendering, 50%')).toBeTruthy();
  });

  it('a new run of the same job starts from its own progress', () => {
    rememberProgress('j1:100', 0.8);

    render(<Harness queue={[row({ status: 'running', progress: 0.1, started_at: 200 })]} />);

    expect(screen.getByText('Rendering, 10%')).toBeTruthy();
  });

  it('draws no progress bar for a job that has not started', () => {
    render(<Harness queue={[row({ status: 'queued', progress: 0 })]} />);

    expect(screen.getByText('Waiting')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('counts only jobs finished today and hides Pause when nothing is queued', () => {
    const yesterday = nowSeconds() - 2 * 24 * 3600;
    render(
      <Harness
        queue={[
          row({ id: 'a', status: 'done', completed_at: nowSeconds() - 60 }),
          row({ id: 'b', status: 'done', completed_at: yesterday }),
          row({ id: 'c', status: 'failed', completed_at: nowSeconds() - 30 }),
        ]}
      />,
    );

    expect(screen.getByText('Finished today: 1')).toBeTruthy();
    expect(screen.getByText('Nothing is rendering.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
  });

  it('pauses the queue and refreshes', async () => {
    vi.mocked(api.toggleQueuePause).mockResolvedValue({});
    const onRefresh = vi.fn();
    render(<Harness queue={[row({ status: 'queued' })]} onRefresh={onRefresh} />);

    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));

    expect(await screen.findByRole('button', { name: 'Resume' })).toBeTruthy();
    expect(api.toggleQueuePause).toHaveBeenCalledWith(true);
    expect(onRefresh).toHaveBeenCalled();
  });

  it('puts Pause back and says so when pausing fails', async () => {
    vi.mocked(api.toggleQueuePause).mockRejectedValue(new Error('offline'));
    render(<Harness queue={[row({ status: 'queued' })]} />);

    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not pause the queue.');
    expect(await screen.findByRole('button', { name: 'Pause' })).toBeTruthy();
  });

  it('keeps Resume when the pause worked but the refresh after it failed', async () => {
    vi.mocked(api.toggleQueuePause).mockResolvedValue({});
    const onRefresh = vi.fn().mockRejectedValue(new Error('refresh failed'));
    render(<Harness queue={[row({ status: 'queued' })]} onRefresh={onRefresh} />);

    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));

    await waitFor(() => expect(onRefresh).toHaveBeenCalled());
    expect(await screen.findByRole('button', { name: 'Resume' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('opens the Queue page from Show all', async () => {
    const onClose = vi.fn();
    render(<Harness queue={[]} onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));

    expect(await screen.findByTestId('pathname')).toHaveTextContent('/queue');
    expect(onClose).toHaveBeenCalled();
  });

  it('closes on Escape and returns focus to the anchor', async () => {
    const onClose = vi.fn();
    render(<Harness queue={[]} onClose={onClose} />);

    const dialog = screen.getByRole('dialog', { name: 'Queue' });
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(dialog, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(await screen.findByRole('button', { name: 'Anchor' }));
  });

  it('closes on a click outside, but not on a click inside', () => {
    const onClose = vi.fn();
    render(<Harness queue={[]} onClose={onClose} />);

    fireEvent.mouseDown(screen.getByText('Nothing is rendering.'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
