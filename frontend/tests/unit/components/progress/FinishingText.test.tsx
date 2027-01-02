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
    renderComplete: true,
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

    it('does not appear while lines are still being rendered', () => {
        render(<PredictiveProgressBar {...lastMoment} progress={0.5} renderComplete={false} />);
        tick();
        expect(screen.queryByText('Finishing...')).toBeNull();
        expect(screen.getByText(/ETA: 0:00/)).toBeTruthy();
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

    it('is gone while the queue is paused', () => {
        const view = render(<PredictiveProgressBar {...lastMoment} />);
        tick();
        act(() => { setProgressPaused(true); });
        view.rerender(<PredictiveProgressBar {...lastMoment} />);
        tick();
        expect(screen.queryByText('Finishing...')).toBeNull();
    });

    it('shows in the queue header at the same time as the row, and leaves with it', () => {
        // The live case: the row's countdown has run out, while the header's own
        // sum of the same estimate still says "1m remaining".
        const job = {
            id: 'job-1', status: 'running', progress: 1, eta_seconds: 30, eta_basis: 'remaining_from_update',
            started_at: nowSeconds - 20, updated_at: nowSeconds - 30, chapter_id: 'c1', engine: 'xtts',
        } as unknown as ProcessingQueueItem;
        const live = { ...job } as any;
        const row = (
            <QueueItem job={job} liveJob={live} isTrulyActive localPaused={false} onRemove={() => {}}
                formatJobTitle={() => 'Chapter'} formatTime={() => '10:00'} engines={[]} />
        );
        const header = <QueueStats queue={[job]} jobs={{ 'job-1': live }} />;
        const view = render(<>{header}</>);
        expect(screen.getByText('1m remaining')).toBeTruthy();
        view.rerender(<>{header}{row}</>);
        tick();
        tick();
        expect(screen.getAllByText('Finishing...')).toHaveLength(2);
        view.rerender(<>{header}</>);
        tick();
        expect(screen.queryByText('Finishing...')).toBeNull();
    });
});
