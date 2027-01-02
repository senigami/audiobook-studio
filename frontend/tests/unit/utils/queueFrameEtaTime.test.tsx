/**
 * #807: `etaUpdatedAt` on a queue.items frame dates the estimate, so a late first
 * estimate is not counted from the job's old update time.
 */
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeStudioSocketEnvelope } from '@/api/contracts/liveEvents';
import { resetPredictiveProgressMemory } from '@/components/progress/PredictiveProgressBar/PredictiveProgressBar';
import { resetProgressClockForTests } from '@/components/progress/progressClock';
import { QueueItem } from '@/components/queue/QueueItem';
import { adaptEventToJobUpdates } from '@/utils/jobEventAdapters';
import { applyJobUpdated, detectNewerRun } from '@/utils/jobUpdateReducer';

const queueFrame = (at: number, payload: Record<string, unknown>) => adaptEventToJobUpdates(normalizeStudioSocketEnvelope({
    frameId: 1,
    receivedAt: new Date(at * 1000).toISOString(),
    data: {
        type: 'studio_event', version: 1, topic: 'queue.items', eventKind: 'queue_item_status',
        emittedAt: at, ids: { jobId: 'j' }, payload: { confidence: 0.3, ...payload },
    },
}));

// proofs/802-post-2-0-sweep/23-progress-late-estimate-trace.json: cold XTTS,
// four lines, the first estimate 21 s into the job.  [seconds, progress, eta]
const TRACE: Array<[number, number, number]> = [
    [24.08, 0.25, 5],
    [25.89, 0.5, 3],
    [27.9, 0.75, 2],
];

describe('the time of a queue frame estimate (#807)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2027-01-02T12:00:00Z'));
        resetPredictiveProgressMemory();
        resetProgressClockForTests();
    });
    afterEach(() => { vi.useRealTimers(); });

    it('is not read as a newer run, so progress still cannot go back', () => {
        const start = Date.now() / 1000;
        const running: any = { id: 'j', status: 'running', progress: 0.5, started_at: start, updated_at: start };
        const updates = queueFrame(start + 30, { status: 'running', progress: 0.25, etaSeconds: 9, startedAt: start, etaUpdatedAt: start + 30 });

        expect(updates.eta_updated_at).toBe(start + 30);
        expect(updates.updated_at).toBeUndefined();
        expect(detectNewerRun(running, updates, 'running')).toBe(false);
        expect(applyJobUpdated({ j: running }, 'j', updates)!.j.progress).toBe(0.5);
    });

    it('lets the row count down after a late first estimate', () => {
        const start = Date.now() / 1000;
        const job: any = { id: 'j', status: 'preparing', progress: 0, started_at: start, updated_at: start, created_at: start, chapter_id: 'c', engine: 'xtts' };
        let jobs: Record<string, any> = { j: job };
        const row = (snapshot: any) => (
            <QueueItem job={snapshot} liveJob={jobs.j} isTrulyActive localPaused={false} onRemove={() => {}}
                formatJobTitle={() => 'Chapter'} formatTime={() => '10:00'} engines={[]} />
        );
        const view = render(row(job));
        const text = () => view.getByTestId('queue-item-progress-bar').textContent ?? '';
        const seen: string[] = [];
        let at = 0;
        const advanceTo = (seconds: number) => {
            while (at < seconds) {
                const step = Math.min(0.25, seconds - at);
                act(() => { vi.advanceTimersByTime(step * 1000); });
                at += step;
                if (at > 26.5) seen.push(text());
            }
        };

        for (const [time, progress, eta] of TRACE) {
            advanceTo(time);
            const now = Date.now() / 1000;
            jobs = applyJobUpdated(jobs, 'j', queueFrame(now, { status: 'running', progress, etaSeconds: eta, startedAt: start, etaUpdatedAt: now }))!;
            view.rerender(row({ ...job, status: 'running', progress, eta_seconds: eta }));
        }
        advanceTo(29);

        expect(seen.filter(line => line.includes('ETA: 0:00'))).toEqual([]);
        const percents = seen.map(line => Number(/(\d+)%/.exec(line)![1]));
        expect(percents).toEqual([...percents].sort((a, b) => a - b));
    });
});
