import { render, screen, act } from '@testing-library/react'
import { PredictiveProgressBar } from '@/components/progress/PredictiveProgressBar/PredictiveProgressBar'
import { describe, it, expect, vi } from 'vitest'

describe('PredictiveProgressBar - Rendering', () => {
    it('shows preparing as an indeterminate state even when live timing data exists', () => {
        const { container } = render(
            <PredictiveProgressBar
                progress={0.42}
                startedAt={100}
                etaSeconds={120}
                label="Proc"
                status="preparing"
                showEta={false}
            />
        )
        // Preparing surfaces via the label + right-side "Working..." text (the status
        // pill was removed); the indeterminate behavior is the .progress-bar-pending fill.
        expect(screen.getAllByText(/Prep|Proc|Working\.\.\./).length).toBeGreaterThan(0)
        expect(container.querySelector('.progress-bar-pending')).toBeTruthy()
    })

    it('can render raw live progress without ETA prediction', () => {
        render(
            <PredictiveProgressBar
                progress={0.16}
                startedAt={undefined}
                etaSeconds={undefined}
                label="Live"
                status="running"
                showEta={false}
                predictive={false}
            />
        )
        expect(screen.getByText('16%')).toBeTruthy()
    })

    it('auto-flips a running bar to finalizing at 100 percent until done arrives', () => {
        const { container } = render(
            <PredictiveProgressBar
                progress={1}
                startedAt={100}
                etaSeconds={120}
                label="Fin"
                status="running"
                showEta={false}
            />
        )
        expect(screen.getByText('Fin')).toBeTruthy()
        const bar = container.querySelector('.progress-bar-finalizing') as HTMLElement
        expect(bar).toBeTruthy()
        expect(bar.style.width).toBe('100%')
    })

    it('activates the progress bar for running jobs even at exactly 0.0 progress', () => {
        const { container } = render(
            <PredictiveProgressBar 
                progress={0} 
                status="running" 
                showEta={false}
            />
        )
        const fill = () => container.querySelector('[data-testid="progress-bar"] > div:last-child > div') as HTMLElement
        expect(fill().style.width).toBe('0%')
        expect(screen.queryByText('Working...')).toBeNull()
        expect(container.querySelector('.progress-bar-pending')).toBeNull()
    })

    it('does not reset visual progress to 0 when the same bar instance receives a new segment-level persistenceKey mid-run', () => {
        // RED: ChapterHeader was using key={job:segment} which caused full remounts on segment
        // transitions. After remount, the bar starts from 0 even though the job is mid-run.
        // This test verifies the bar KEEPS its progress when only persistenceKey changes (no remount).
        const { rerender, container } = render(
            <PredictiveProgressBar
                progress={0.45}
                startedAt={Date.now() / 1000 - 10}
                etaSeconds={30}
                etaBasis="remaining_from_update"
                persistenceKey="job-abc:seg-1:1234"
                status="running"
                label="Prog"
                predictive={true}
                allowBackwardProgress={false}
                showEta={false}
            />
        )

        const fill = () => container.querySelector('[data-testid="progress-bar"] > div:last-child > div') as HTMLElement
        // Bar should be near 45% (initial progress)
        const beforeWidth = parseFloat(fill().style.width)
        expect(beforeWidth).toBeGreaterThan(30)

        // Simulate segment transition: same component instance (no React key remount),
        // only persistenceKey changes to a new segment. Progress resets to 0 for new segment.
        rerender(
            <PredictiveProgressBar
                progress={0}
                startedAt={Date.now() / 1000 - 10}
                etaSeconds={30}
                etaBasis="remaining_from_update"
                persistenceKey="job-abc:seg-2:1234"
                status="running"
                label="Prog"
                predictive={true}
                allowBackwardProgress={false}
                showEta={false}
            />
        )

        // Even though progress=0, allowBackwardProgress=false means the bar must not
        // snap backward below the memory floor from seg-1. Visual should stay >= 30%.
        // (Without the key-remount bug, the bar animates smoothly; it will not jump to 0%.)
        const afterWidth = parseFloat(fill().style.width)
        expect(afterWidth).toBeGreaterThan(30)
        expect(screen.queryByText('0%')).toBeNull()
    })

    // Gap 1: busyLabel override — per-bar label for the model-load indeterminate window.
    // R1 revert-check: pre-change PredictiveProgressBar ignores the busyLabel prop entirely
    // (prop doesn't exist), so it falls back to getBusyStatusText → 'Preparing…'.
    // Post-change: when indeterminate && busyLabel, the override text is rendered instead.
    it('(BUSY-LABEL) renders busyLabel text when indeterminate=true and busyLabel is provided', () => {
        render(
            <PredictiveProgressBar
                progress={0}
                status="preparing"
                indeterminate={true}
                busyLabel="Preparing… / Loading voice model…"
                showEta={true}
                showLabel={true}
                label="Segment"
            />
        )
        // R1: fails pre-change because busyLabel prop is not consumed — text shows 'Preparing…' not the override
        expect(screen.getByText('Preparing… / Loading voice model…')).toBeTruthy()
        expect(screen.queryByText('Preparing…')).toBeNull()
    })

    it('(BUSY-LABEL) busyLabel is ignored when NOT indeterminate (finalizing still works)', () => {
        render(
            <PredictiveProgressBar
                progress={0.9}
                status="finalizing"
                busyLabel="Preparing… / Loading voice model…"
                showEta={true}
                showLabel={true}
                label="Segment"
            />
        )
        // finalizing is NOT indeterminate; busyLabel must be ignored; 'Finalizing...' must show
        expect(screen.getByText('Finalizing...')).toBeTruthy()
        expect(screen.queryByText('Preparing… / Loading voice model…')).toBeNull()
    })
})
