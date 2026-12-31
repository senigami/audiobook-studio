import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { GlobalQueue } from '@/components/queue/GlobalQueue'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { api } from '@/api'
import React from 'react'
import { BACKEND_JOB_SHAPES } from '../../../helpers/jobKindShapes'

// Mock the API
vi.mock('@/api', () => ({
    api: {
        reorderProcessingQueue: vi.fn(),
        removeProcessingQueue: vi.fn().mockResolvedValue({}),
        clearProcessingQueue: vi.fn().mockResolvedValue({}),
        clearCompletedJobs: vi.fn().mockResolvedValue({}),
        toggleQueuePause: vi.fn().mockResolvedValue({}),
        cancelChapterGeneration: vi.fn().mockResolvedValue({}),
    }
}))

// Mock predictive progress bar
vi.mock('@/components/progress/PredictiveProgressBar/PredictiveProgressBar', () => ({
  PredictiveProgressBar: ({
    progress,
    label,
    dataTestId,
    onDisplayProgress
  }: any) => {
    React.useEffect(() => {
      onDisplayProgress?.(progress);
    }, [progress, onDisplayProgress]);

    return (
      <div
        data-testid={dataTestId || "progress-bar"}
        data-progress={progress}
      >
        {label}
      </div>
    );
  }
}))

describe('GlobalQueue', () => {
    const mockJobs = [
        { id: 'job-1', status: 'running', chapter_title: 'Chapter 1', project_name: 'Project A', split_part: 0, progress: 0.5 },
        { id: 'job-2', status: 'queued', chapter_title: 'Chapter 2', project_name: 'Project A', split_part: 0 },
        { id: 'job-3', status: 'done', chapter_title: 'Chapter 3', project_name: 'Project A', split_part: 0 }
    ]

    beforeEach(() => {
        vi.clearAllMocks()
        window.scrollTo = vi.fn()
    })

    it('prefers custom titles over raw chapter titles when present', async () => {
        const customItem = {
            id: 'job-seg',
            status: 'running',
            chapter_title: 'overview',
            custom_title: 'overview * Part 5: Custom Title',
            project_name: 'Project A',
            split_part: 0,
            progress: 0.5
        };

        render(<GlobalQueue queue={[customItem] as any[]} />)

        expect(await screen.findByText('overview * Part 5: Custom Title')).toBeTruthy()
        expect(screen.queryByText(/^overview$/i)).toBeNull()
    })

    it('does not render segment-scoped overlay jobs as separate active items', () => {
        const segmentItem = {
            id: 'job-seg-1',
            status: 'running',
            chapter_title: 'overview',
            custom_title: 'overview * Part 5: segment #7',
            project_name: 'Project A',
            split_part: 0,
            progress: 0.5,
            segment_ids: ['seg-1']
        };

        render(<GlobalQueue queue={[segmentItem] as any[]} />)

        // Queue is empty because segment jobs are filtered out
        expect(screen.queryByText('overview * Part 5: segment #7')).toBeNull()
        expect(screen.getByText(/Queue is empty/i)).toBeTruthy()
    })

    it('chapter-scoped jobs still render in the main queue', async () => {
        const chapterItem = {
            id: 'job-chap-1',
            status: 'running',
            chapter_title: 'Chapter 1',
            project_name: 'Project A',
            split_part: 0,
            progress: 0.5
        };

        render(<GlobalQueue queue={[chapterItem] as any[]} />)

        expect(await screen.findByText('Chapter 1')).toBeTruthy()
        expect(screen.queryByText(/Queue is empty/i)).toBeNull()
    })

    it('keeps grouped chapter jobs visible after active segment progress starts', async () => {
        const groupedChapterItem = {
            id: 'job-grouped-chap-1',
            status: 'running',
            chapter_title: 'Chapter 1',
            project_name: 'Project A',
            split_part: 0,
            progress: 0.5,
            render_group_count: 2,
            active_segment_id: 'seg-1',
            active_segment_progress: 0.2,
        };

        render(<GlobalQueue queue={[groupedChapterItem] as any[]} />)

        expect(await screen.findByText('Chapter 1')).toBeTruthy()
        expect(screen.queryByText(/Queue is empty/i)).toBeNull()
    })

    it('toggles pause state', async () => {
        // Now relying on the api mock instead of fetch
        render(<GlobalQueue paused={false} queue={mockJobs as any[]} />)
        
        const pauseBtn = await screen.findByText(/Pause All Jobs/i)
        fireEvent.click(pauseBtn)
        
        expect(api.toggleQueuePause).toHaveBeenCalledWith(true)
        expect(await screen.findByText(/Resume Processing/i)).toBeTruthy()
    })

    it('toggles history visibility and shows start/end times', async () => {
        const startTime = 1710000000; // Example timestamp
        const endTime = 1710000060;   // 1 minute later
        const mockJobsWithTime = [
            ...mockJobs.filter(j => j.id !== 'job-3'),
            { 
                id: 'job-3', 
                status: 'done', 
                chapter_title: 'Chapter 3', 
                project_name: 'Project A', 
                split_part: 0, 
                started_at: startTime, 
                completed_at: endTime 
            }
        ]

        render(<GlobalQueue queue={mockJobsWithTime as any[]} />)
        
        const historyToggle = await screen.findByText(/Completed \/ Failed History/i)
        
        // Initially should not show chapter 3 (it's done)
        expect(screen.queryByText('Chapter 3')).toBeNull()
        
        fireEvent.click(historyToggle)
        
        // Now it should be visible
        expect(await screen.findByText('Chapter 3')).toBeTruthy()

        // Check for formatted times (note: formatting depends on locale, but should contain the time)
        // Since we implementation used toLocaleTimeString, we just check for presence of time parts or the arrow
        expect(screen.getByText(/→/)).toBeTruthy()
    })

    it('a cancelled history row shows a grey Cancelled capsule and where it stopped, never a red reason', async () => {
        const queue = [{
            id: 'job-c', status: 'cancelled', chapter_title: 'Chapter 2: Harbour', project_name: 'Project A',
            split_part: 0, progress: 0.3, completed_at: 1710000060,
            log: 'Rendering segment 12 of 40',
            cancelled_segments_done: 12, cancelled_segments_total: 40,
        }];
        render(<GlobalQueue queue={queue as any[]} />)
        fireEvent.click(await screen.findByText(/Completed \/ Failed History/i))

        const capsule = await screen.findByTestId('queue-history-status')
        expect(capsule.textContent).toBe('Cancelled')
        expect(capsule.dataset.tone).toBe('neutral')
        expect(capsule.style.background).toBe('var(--surface-alt)')
        expect(screen.getByTestId('queue-history-stopped').textContent).toBe('Stopped at 12 of 40 segments')
        expect(screen.queryByText(/Reason:/i)).toBeNull()
        expect(screen.queryByText(/Rendering segment 12 of 40/)).toBeNull()
    })

    it('a cancelled row without segment metadata shows no stop line rather than the last progress message', async () => {
        const queue = [{
            id: 'job-c2', status: 'cancelled', chapter_title: 'Chapter 4', project_name: 'Project A',
            split_part: 0, completed_at: 1710000060, log: 'Rendering segment 3 of 9',
        }];
        render(<GlobalQueue queue={queue as any[]} />)
        fireEvent.click(await screen.findByText(/Completed \/ Failed History/i))
        expect((await screen.findByTestId('queue-history-status')).textContent).toBe('Cancelled')
        expect(screen.queryByTestId('queue-history-stopped')).toBeNull()
        expect(screen.queryByText(/Rendering segment 3 of 9/)).toBeNull()
    })

    it('shows a timestamp for failed history jobs without a start time', async () => {
        const failedAt = 1710000060;
        const queue = [
            {
                id: 'job-failed',
                status: 'failed',
                chapter_title: 'Failed Chapter',
                project_name: 'Project A',
                split_part: 0,
                progress: 1,
                finished_at: failedAt,
                completed_at: failedAt,
                updated_at: failedAt,
                error: 'Mixed synthesis returned failed',
            },
        ];

        render(<GlobalQueue queue={queue as any[]} />)

        fireEvent.click(await screen.findByText(/Completed \/ Failed History/i))

        expect(await screen.findByText('Failed Chapter')).toBeTruthy()
        expect(screen.getByTestId('queue-history-status').textContent).toBe('Failed')
        expect(screen.getByTestId('queue-history-status').dataset.tone).toBe('error')
        expect(screen.getByText(/Reason:/i)).toBeTruthy()
        expect(screen.getByText(/Mixed synthesis returned failed/i)).toBeTruthy()
        // GlobalQueue falls back to completed_at (no started_at) and formats it via the
        // same Date#toLocaleString options as the component's formatTime helper.
        const expectedTime = new Date(failedAt * 1000).toLocaleString([], {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        });
        expect(screen.getByText(expectedTime)).toBeTruthy()
    })

    it('shows completed output metadata in history when available', async () => {
        const queue = [
            {
                id: 'job-done-metadata',
                status: 'done',
                chapter_title: 'Chapter With Metadata',
                project_name: 'Project A',
                split_part: 0,
                produced_audio_length: 75.4,
                produced_chars: 1234,
                produced_segment_count: 5,
            },
        ];

        render(<GlobalQueue queue={queue as any[]} />)

        fireEvent.click(await screen.findByText(/Completed \/ Failed History/i))

        expect(await screen.findByText('Chapter With Metadata')).toBeTruthy()
        expect(screen.getByText('1m 15s')).toBeTruthy()
        expect(screen.getByText('1,234 chars • 5 segments')).toBeTruthy()
    })

    it('uses live job metadata to label voice test queue rows without a hard refresh', async () => {
        const queue = [
            {
                id: 'voice-job-1',
                status: 'done',
                project_name: null,
                chapter_title: null,
                split_part: 0,
                completed_at: 1710000060,
            },
        ];
        const jobs = {
            'voice-job-1': {
                id: 'voice-job-1',
                engine: 'voice_test',
                kind: 'voice_test',
                status: 'done',
                custom_title: 'Building voice for Dark Fantasy: Default',
                started_at: 1710000000,
                finished_at: 1710000060,
                produced_audio_length: 26.4,
                produced_chars: 400,
                produced_segment_count: 1,
            },
        };

        render(<GlobalQueue queue={queue as any[]} jobs={jobs as any} />);

        fireEvent.click(await screen.findByText(/Completed \/ Failed History/i));

        expect(await screen.findByText('Building voice for Dark Fantasy: Default')).toBeTruthy();
        expect(screen.getByText('Voice Preview')).toBeTruthy();
        expect(screen.getByText('26.4s')).toBeTruthy();
        // Singular: produced_segment_count is 1, so the label must read
        // "1 segment" not "1 segments" (pluralization fix).
        expect(screen.getByText('400 chars • 1 segment')).toBeTruthy();
    })

    // #337: the API chip files gateway jobs by kind, so a gateway job that
    // carries its real engine id (xtts) still lands under API.
    it('lists a gateway job under the API history chip by kind', async () => {
        const row = { status: 'done', project_name: null, chapter_title: null, split_part: 0, completed_at: 1710000060 };
        const queue = [
            { ...row, id: 'api-job-1', custom_title: 'Gateway render', engine: 'xtts', kind: 'api_synthesis' },
            { ...row, id: 'chap-job-1', custom_title: 'Chapter render', engine: 'xtts', kind: 'synthesis' },
        ];

        render(<GlobalQueue queue={queue as any[]} historyFilter="API" />);
        fireEvent.click(await screen.findByText(/Completed \/ Failed History/i));

        expect(await screen.findByText('Gateway render')).toBeTruthy();
        expect(screen.queryByText('Chapter render')).toBeNull();
    })

    it('calls clear completed from ActionMenu', async () => {
        render(<GlobalQueue queue={mockJobs as any[]} />)
        
        // The kebab names what it acts on (#501).
        const menuBtn = await screen.findByRole('button', { name: 'More actions for the queue' })
        fireEvent.click(menuBtn)
        
        const clearCompletedBtn = await screen.findByText(/Clear Completed/i)
        fireEvent.click(clearCompletedBtn)
        
        expect(api.clearCompletedJobs).toHaveBeenCalled()
    })

    it('removes a queued job behind the undo window', async () => {
        render(<GlobalQueue queue={mockJobs as any[]} />)

        const removeBtn = await screen.findByRole('button', { name: /^Remove .+ from queue$/i })
        vi.useFakeTimers();
        fireEvent.click(removeBtn)
        expect(api.removeProcessingQueue).not.toHaveBeenCalled()

        // The request only fires once the undo window elapses.
        await act(async () => {
            vi.advanceTimersByTime(10000);
            await Promise.resolve();
        });
        vi.useRealTimers();

        expect(api.removeProcessingQueue).toHaveBeenCalledWith('job-2')
    })

    it('stops a running job at once after the confirmation', async () => {
        render(<GlobalQueue queue={mockJobs as any[]} />)

        const cancelBtn = await screen.findByRole('button', { name: /Cancel Job/i })
        fireEvent.click(cancelBtn)

        expect(await screen.findByText('Stop Rendering?')).toBeTruthy()
        expect(screen.getByRole('button', { name: 'Keep Rendering' })).toBeTruthy()
        expect(api.removeProcessingQueue).not.toHaveBeenCalled()

        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Stop Rendering' }))
        })

        await waitFor(() => {
            expect(api.removeProcessingQueue).toHaveBeenCalledWith('job-1')
        })
    })

    it('calls clearProcessingQueue after confirmation', async () => {
        render(<GlobalQueue queue={mockJobs as any[]} />)
        
        const menuBtn = await screen.findByRole('button', { name: /more actions/i })
        fireEvent.click(menuBtn)
        
        const clearAllBtn = await screen.findByText(/Clear All/i)
        fireEvent.click(clearAllBtn)

        expect(await screen.findByText(/Are you sure you want to clear all/i)).toBeTruthy()
        
        // Find and click the confirm button in the modal
        const confirmBtn = await screen.findByText('Clear All', { selector: 'button' })
        await act(async () => {
            fireEvent.click(confirmBtn)
        })
        
        await waitFor(() => {
            expect(api.clearProcessingQueue).toHaveBeenCalled()
        })
    })

    it('trusts merged queue status as authoritative even if legacy liveJob is stale', async () => {
        const mergedQueue = [
            { id: 'job-1', status: 'running', chapter_title: 'Authoritative Chapter', progress: 0.5 } as any
        ];
        // Legacy job says finalizing (Priority 4) but authoritative queue says running (Priority 3)
        const legacyJobs = {
            'job-1': { id: 'job-1', status: 'finalizing', progress: 0.5 } as any
        };

        render(<GlobalQueue queue={mergedQueue} jobs={legacyJobs} />)
        
        // Should show 'Processing Now (1)' because it trusts 'running' status
        expect(await screen.findByText(/Processing Now \(1\)/i)).toBeTruthy();
        
        // PredictiveProgressBar label for running is "Processing..."
        expect(screen.getByText(/Processing\.\.\./i)).toBeTruthy();
        expect(screen.queryByText(/Finalizing\.\.\./i)).toBeNull();
    })

    it('does not resurrect stale progress from liveJob when the merged queue row is queued or preparing', () => {
        const mergedQueue = [
            { id: 'job-stale-progress', status: 'preparing', progress: 0, chapter_title: 'Preparing Chapter' } as any
        ];
        // liveJob says running and progress is 0.77 (stale)
        const legacyJobs = {
            'job-stale-progress': { id: 'job-stale-progress', status: 'running', progress: 0.77 } as any
        };

        render(<GlobalQueue queue={mergedQueue} jobs={legacyJobs} />);

        // The job status is preparing, so its progress should be 0 (not 0.77)
        // The display label should be "Preparing..."
        expect(screen.getByText('Preparing...')).toBeTruthy();
        expect(screen.getByTestId('queue-item-progress-bar')).toHaveAttribute('data-progress', '0');
    });

    it('identifies chapter jobs without engine-name heuristics', () => {
        const queue = [
            {
                id: 'job-custom-engine',
                status: 'running',
                progress: 0.5,
                chapter_title: 'Custom Engine Chapter',
                engine: 'my-custom-plugin-tts', // Not xtts or mixed
            } as any
        ];
        render(<GlobalQueue queue={queue} />);

        // It should identify it as a chapter-scoped job and render it in the processing now section
        expect(screen.getByText('Custom Engine Chapter')).toBeTruthy();
        expect(screen.queryByText(/Queue is empty/i)).toBeNull();
    });

    it('keeps a done queue row with progress below 1.0 mounted in the active section until visual completion', async () => {
        vi.useFakeTimers();
        const queue = [
            {
                id: 'job-pending-visual',
                status: 'done',
                progress: 0.7,
                chapter_title: 'Catch-Up Chapter',
            } as any
        ];

        const { rerender } = render(<GlobalQueue queue={queue} />);

        // It should be under "Processing Now" because it is visually pending
        expect(screen.getByText(/Processing Now/i)).toBeTruthy();
        expect(screen.getByText('Catch-Up Chapter')).toBeTruthy();

        // Rerender with 1.0 progress (representing completed done-transition)
        const queueDone = [
            {
                ...queue[0],
                progress: 1.0
            }
        ];
        rerender(<GlobalQueue queue={queueDone} />);

        // Still visible briefly due to the 0.5s delay
        expect(screen.queryByText('Catch-Up Chapter')).toBeTruthy();

        // Advance timers by 0.5s
        await act(async () => {
            vi.advanceTimersByTime(500);
        });

        // Now it should be allowed to disappear from the active section (Processing Now is gone/empty)
        expect(screen.queryByText(/Processing Now/i)).toBeNull();

        vi.useRealTimers();
    });

    it('retains a done queue row when transitioning from active to done even if progress is already 1.0', async () => {
        vi.useFakeTimers();
        const queueActive = [
            {
                id: 'job-transition-1',
                status: 'running',
                progress: 0.8,
                chapter_title: 'Transition Chapter',
            } as any
        ];

        const { rerender } = render(<GlobalQueue queue={queueActive} />);

        // Should be active/Processing Now
        expect(screen.getByText(/Processing Now/i)).toBeTruthy();
        expect(screen.getByText('Transition Chapter')).toBeTruthy();

        // Transition to done with progress 1.0 immediately
        const queueDone = [
            {
                id: 'job-transition-1',
                status: 'done',
                progress: 1.0,
                chapter_title: 'Transition Chapter',
            } as any
        ];
        rerender(<GlobalQueue queue={queueDone} />);

        // It must remain visually pending (Processing Now is still present, item is still mounted)
        expect(screen.queryByText(/Processing Now/i)).toBeTruthy();
        expect(screen.queryByText('Transition Chapter')).toBeTruthy();

        // Rerender with 1.0 progress again to simulate a tick
        rerender(<GlobalQueue queue={queueDone} />);
        expect(screen.queryByText('Transition Chapter')).toBeTruthy();

        // Nothing left to cancel, and the heading counts the card under it (#783).
        expect(screen.queryByRole('button', { name: /Cancel job/i })).toBeNull();
        expect(screen.getByText('Processing Now (1)')).toBeTruthy();

        // It leaves within a couple of seconds, not when the queue ends.
        await act(async () => {
            vi.advanceTimersByTime(2100);
        });

        // Now it should be allowed to disappear
        expect(screen.queryByText(/Processing Now/i)).toBeNull();

        vi.useRealTimers();
    });

    // #337: formatJobTitle names the book assembly by kind. Pinned for every
    // engine/kind pair the backend sends, in the active list and in History.
    describe('job titles by kind (#337)', () => {
        const titleFor = (kind: string) => kind === 'assembly' ? 'Assembling m4b for: Book One' : 'Book One';

        it.each(BACKEND_JOB_SHAPES)('$label keeps its active-row title', async ({ engine, kind }) => {
            const row = { id: 'job-k', status: 'running', custom_title: 'Book One', project_name: null, chapter_title: null, split_part: 0, progress: 0.5, engine, kind };
            render(<GlobalQueue queue={[row] as any[]} />)
            expect(await screen.findByText(titleFor(kind))).toBeTruthy()
        })

        it.each(BACKEND_JOB_SHAPES)('$label keeps its History title', async ({ engine, kind }) => {
            const row = { id: 'job-k', status: 'done', custom_title: 'Book One', project_name: null, chapter_title: null, split_part: 0, completed_at: 1710000060, engine, kind };
            render(<GlobalQueue queue={[row] as any[]} />)
            fireEvent.click(await screen.findByText(/Completed \/ Failed History/i))
            expect(await screen.findByText(titleFor(kind))).toBeTruthy()
        })

        it('reads the kind from the live job when the queue row has none', async () => {
            const row = { id: 'job-k', status: 'running', custom_title: 'Book One', project_name: null, chapter_title: null, split_part: 0, progress: 0.5 }
            const jobs = { 'job-k': { id: 'job-k', status: 'running', engine: 'audiobook', kind: 'assembly' } }
            render(<GlobalQueue queue={[row] as any[]} jobs={jobs as any} />)
            expect(await screen.findByText('Assembling m4b for: Book One')).toBeTruthy()
        })

        it('decides on kind, not on an engine id', async () => {
            const row = { id: 'job-k', status: 'running', custom_title: 'Book One', project_name: null, chapter_title: null, split_part: 0, progress: 0.5, engine: 'audiobook', kind: 'synthesis' }
            render(<GlobalQueue queue={[row] as any[]} />)
            expect(await screen.findByText('Book One')).toBeTruthy()
            expect(screen.queryByText(/Assembling m4b/)).toBeNull()
        })
    })
})
