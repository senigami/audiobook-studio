/**
 * #807: in the last moment of a render the row and the queue header read
 * "Finishing..." in place of a run-out estimate.
 */
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PredictiveProgressBar, resetPredictiveProgressMemory, type PredictiveProgressBarProps } from '@/components/progress/PredictiveProgressBar/PredictiveProgressBar';
import { resetProgressClockForTests, setProgressPaused } from '@/components/progress/progressClock';
import { QueueItem } from '@/components/queue/QueueItem';
import { QueueStats } from '@/components/queue/QueueStats';
import type { ProcessingQueueItem } from '@/types';

const NOW = new Date('2027-01-02T12:00:00Z');
const nowSeconds = NOW.getTime() / 1000;

// The run's last frame: every line rendered, estimate run out, job not ended.
const lastMoment: PredictiveProgressBarProps = {
    progress: 1,
    startedAt: nowSeconds - 20,
    updatedAt: nowSeconds,
    etaSeconds: 0,
    etaBasis: 'remaining_from_update',
    status: 'running',
};

describe('Finishing... in the last moment of a render (#807)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
        resetPredictiveProgressMemory();
        resetProgressClockForTests();
    });
    afterEach(() => {
        vi.useRealTimers();
        resetProgressClockForTests();
    });

    const tick = () => act(() => { vi.advanceTimersByTime(500); });

    it('replaces 0:00 with Finishing... and keeps the percent', () => {
        render(<PredictiveProgressBar {...lastMoment} />);
        tick();
        expect(screen.getByText('Finishing...')).toBeTruthy();
        expect(screen.getByText('100%')).toBeTruthy();
        expect(screen.queryByText(/0:00/)).toBeNull();
    });

    it('replaces 0:00 at 100% even while the server still counts lines to render', () => {
        // The live case: the countdown runs out with lines still rendering,
        // and the fill travels on to 100%.
        render(<PredictiveProgressBar {...lastMoment} progress={0.25} startedAt={nowSeconds} etaSeconds={1} />);
        tick();
        tick();
        tick();
        expect(screen.getByText('100%')).toBeTruthy();
        expect(screen.getByText('Finishing...')).toBeTruthy();
        expect(screen.queryByText(/0:00/)).toBeNull();
    });

    it('stays when a later frame drops the estimate', () => {
        const view = render(<PredictiveProgressBar {...lastMoment} />);
        tick();
        view.rerender(<PredictiveProgressBar {...lastMoment} etaSeconds={undefined} etaBasis={undefined} />);
        tick();
        expect(screen.getByText('Finishing...')).toBeTruthy();
    });

    it.each(['done', 'failed', 'cancelled', 'queued'])('is gone once the job is %s', (status) => {
        const view = render(<PredictiveProgressBar {...lastMoment} />);
        tick();
        view.rerender(<PredictiveProgressBar {...lastMoment} status={status} />);
        tick();
        expect(screen.queryByText('Finishing...')).toBeNull();
    });

    it('is gone while the queue is paused, and no 0:00 takes its place', () => {
        const view = render(<PredictiveProgressBar {...lastMoment} />);
        tick();
        act(() => { setProgressPaused(true); });
        view.rerender(<PredictiveProgressBar {...lastMoment} />);
        tick();
        expect(screen.queryByText('Finishing...')).toBeNull();
        expect(screen.queryByText(/0:00/)).toBeNull();
        expect(screen.getByText('100%')).toBeTruthy();
    });

    it('shows neither Finishing... nor 0:00 while the job is cancelling', () => {
        const view = render(<PredictiveProgressBar {...lastMoment} />);
        tick();
        view.rerender(<PredictiveProgressBar {...lastMoment} status="cancelling" />);
        tick();
        expect(screen.queryByText('Finishing...')).toBeNull();
        expect(screen.queryByText(/0:00/)).toBeNull();
    });

    // The live case: the row's countdown has run out, while the header's own
    // sum of the same estimate still says "1m remaining".
    const job = (id: string, over: Record<string, unknown> = {}) => ({
        id, status: 'running', progress: 1, eta_seconds: 30, eta_basis: 'remaining_from_update',
        started_at: nowSeconds - 20, updated_at: nowSeconds - 30, chapter_id: 'c1', engine: 'xtts', ...over,
    } as unknown as ProcessingQueueItem);
    const row = (item: ProcessingQueueItem) => (
        <QueueItem key={item.id} job={item} liveJob={item as any} isTrulyActive localPaused={false} onRemove={() => {}}
            formatJobTitle={() => 'Chapter'} formatTime={() => '10:00'} engines={[]} />
    );
    const header = (...items: ProcessingQueueItem[]) =>
        <QueueStats queue={items} jobs={Object.fromEntries(items.map(i => [i.id, i as any]))} />;

    it('shows in the queue header at the same time as the row, and leaves with it', () => {
        const only = job('job-1');
        const view = render(<>{header(only)}</>);
        expect(screen.getByText('1m remaining')).toBeTruthy();
        view.rerender(<>{header(only)}{row(only)}</>);
        tick();
        tick();
        expect(screen.getAllByText('Finishing...')).toHaveLength(2);
        view.rerender(<>{header(only)}</>);
        tick();
        expect(screen.queryByText('Finishing...')).toBeNull();
    });

    it('is not said by the header while the row is under 100%', () => {
        // The estimate has run out on the header's clock; the row's fill has not arrived.
        const only = job('job-1', { eta_seconds: 10, eta_basis: undefined });
        render(<>{header(only)}</>);
        expect(screen.queryByText('Finishing...')).toBeNull();
        expect(screen.queryByText(/remaining/)).toBeNull();
    });

    it('is not said by the header while another job is still to come', () => {
        const first = job('job-1');
        const next = job('job-2', { status: 'queued', progress: 0, eta_seconds: 0, started_at: undefined });
        render(<>{header(first, next)}{row(first)}</>);
        tick();
        tick();
        expect(screen.getAllByText('Finishing...')).toHaveLength(1);
    });

    it('stays in the header when one of two surfaces showing the row closes', () => {
        const only = job('job-1');
        const view = render(<>{header(only)}<div>{row(only)}</div><div>{row(only)}</div></>);
        tick();
        tick();
        view.rerender(<>{header(only)}<div>{row(only)}</div></>);
        tick();
        expect(screen.getAllByText('Finishing...')).toHaveLength(2);
    });
});
