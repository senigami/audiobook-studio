import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { QueueStats } from '@/components/queue/QueueStats';

describe('QueueStats', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        // Mock Date.now() to a fixed time
        vi.setSystemTime(new Date('2026-03-16T12:00:00Z'));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('returns null when queue is empty', () => {
        const { container } = render(<QueueStats queue={[]} jobs={{}} />);
        expect(container.firstChild).toBeNull();
    });

    it('returns null if any active processing item is missing an eta_seconds on its job', () => {
        const queue = [
            { id: '1', status: 'queued', char_count: 1000 } as any,
            { id: '2', status: 'running', char_count: 2000 } as any
        ];
        const jobs = {
            '2': { id: '2', status: 'running', progress: 0.5 } as any // missing eta_seconds
        };
        const { container } = render(<QueueStats queue={queue} jobs={jobs} />);
        expect(container.firstChild).toBeNull();
    });

    it('calculates and formats minutes correctly when all items have eta_seconds', () => {
        const queue = [
            { id: '1', status: 'queued' } as any,
            { id: '2', status: 'queued' } as any
        ];
        const jobs = {
            '1': { id: '1', status: 'queued', eta_seconds: 120 } as any,
            '2': { id: '2', status: 'queued', eta_seconds: 60 } as any
        };
        render(<QueueStats queue={queue} jobs={jobs} />);
        
        // 120 + 60 = 180 seconds = 3 minutes
        expect(screen.getByText('3m remaining')).toBeDefined();
    });

    it('formats days, hours, and minutes correctly', () => {
        const queue = [
            { id: '1', status: 'queued' } as any
        ];
        const jobs = {
            '1': { id: '1', status: 'queued', eta_seconds: 86400 + 3600 + 120 } as any // 1d 1h 2m
        };
        render(<QueueStats queue={queue} jobs={jobs} />);
        
        expect(screen.getByText('1d 1h 2m remaining')).toBeDefined();
    });

    it('updates in real-time as time passes', async () => {
        const startTimestamp = Date.now() / 1000;
        const queue = [
            { id: 'job-1', status: 'running' } as any
        ];
        const jobs = {
            'job-1': { 
                id: 'job-1', 
                status: 'running', 
                progress: 0.5, 
                started_at: startTimestamp,
                eta_seconds: 150 // 150 seconds remaining at 50%
            } as any
        };
        render(<QueueStats queue={queue} jobs={jobs} />);

        // 150s = 2.5 minutes -> 3m (due to Math.ceil)
        expect(screen.getByText('3m remaining')).toBeDefined();

        // Advance time by 31 seconds
        act(() => {
            vi.advanceTimersByTime(31000);
        });

        // 150 - 31 = 119s = 1.98 minutes -> 2m
        expect(screen.getByText('2m remaining')).toBeDefined();
        
        // Advance time by another 60 seconds
        act(() => {
            vi.advanceTimersByTime(60000);
        });

        // 119 - 60 = 59s = 0.98 minutes -> 1m
        expect(screen.getByText('1m remaining')).toBeDefined();
    });

    it('shows "Finishing..." when total seconds reach 0', () => {
        const queue = [
            { id: '1', status: 'running' } as any
        ];
        const jobs = {
            '1': { id: '1', status: 'running', progress: 0.999, eta_seconds: 0 } as any
        };
        render(<QueueStats queue={queue} jobs={jobs} />);
        
        expect(screen.getByText('Finishing...')).toBeDefined();
    });

    it('counts a remaining-time estimate down from when it was made, so it ends with the bar (#770)', () => {
        const madeAt = Date.now() / 1000;
        const queue = [{ id: '1', status: 'running' } as any];
        const jobs = {
            '1': {
                id: '1',
                status: 'running',
                progress: 0.75,
                eta_seconds: 2,
                eta_basis: 'remaining_from_update',
                eta_updated_at: madeAt,
            } as any,
        };
        render(<QueueStats queue={queue} jobs={jobs} />);
        expect(screen.getByText('1m remaining')).toBeDefined();

        act(() => {
            vi.advanceTimersByTime(3000);
        });

        expect(screen.getByText('Finishing...')).toBeDefined();
    });

    it('does not count a waiting job\'s estimate down while it waits', () => {
        const madeAt = Date.now() / 1000;
        const queue = [{ id: '1', status: 'queued' } as any];
        const jobs = {
            '1': { id: '1', status: 'queued', eta_seconds: 60, eta_basis: 'remaining_from_update', eta_updated_at: madeAt } as any,
        };
        render(<QueueStats queue={queue} jobs={jobs} />);

        act(() => {
            vi.advanceTimersByTime(120000);
        });

        expect(screen.getByText('1m remaining')).toBeDefined();
    });

    it('returns null when a waiting_for_resources job has no eta_seconds, like a queued one', () => {
        const queue = [
            { id: '1', status: 'running' } as any,
            { id: '2', status: 'waiting_for_resources' } as any
        ];
        const jobs = {
            '1': { id: '1', status: 'running', progress: 0.5, eta_seconds: 120 } as any,
            '2': { id: '2', status: 'waiting_for_resources', progress: 0 } as any
        };
        const { container } = render(<QueueStats queue={queue} jobs={jobs} />);
        expect(container.firstChild).toBeNull();
    });

    it('adds a waiting_for_resources job with an eta_seconds to the total', () => {
        const queue = [
            { id: '1', status: 'running' } as any,
            { id: '2', status: 'waiting_for_resources' } as any
        ];
        const jobs = {
            '1': { id: '1', status: 'running', progress: 0.5, eta_seconds: 120 } as any, // 60s left
            '2': { id: '2', status: 'waiting_for_resources', progress: 0, eta_seconds: 60 } as any
        };
        render(<QueueStats queue={queue} jobs={jobs} />);
        expect(screen.getByText('2m remaining')).toBeDefined();
    });
});
