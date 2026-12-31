import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    PredictiveProgressBar,
    resetPredictiveProgressMemory,
    type PredictiveProgressDebugSnapshot,
} from '@/components/progress/PredictiveProgressBar/PredictiveProgressBar'

const START_MS = 1_000_000

describe('PredictiveProgressBar after a wait in the queue', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        vi.setSystemTime(START_MS)
        resetPredictiveProgressMemory()
    })
    afterEach(() => {
        vi.useRealTimers()
    })

    for (const allowBackward of [false, true]) {
        it(`does not count the wait as progress (allowBackwardProgress=${allowBackward})`, () => {
            const seen: number[] = []
            const bar = (status: string, etaSeconds?: number) => (
                <PredictiveProgressBar
                    progress={0}
                    status={status}
                    persistenceKey="job-3"
                    etaSeconds={etaSeconds}
                    etaBasis="remaining_from_update"
                    updatedAt={Date.now() / 1000}
                    allowBackwardProgress={allowBackward}
                    onDebugSnapshot={(snap: PredictiveProgressDebugSnapshot) => { seen.push(snap.localProgress) }}
                />
            )
            const { rerender } = render(bar('queued'))
            act(() => { vi.advanceTimersByTime(17_000) })

            seen.length = 0
            rerender(bar('running', 6))
            expect(Math.max(...seen)).toBeLessThan(0.05)

            act(() => { vi.advanceTimersByTime(3_000) })
            const later = seen[seen.length - 1]
            expect(later).toBeGreaterThan(0.3)
            expect(later).toBeLessThan(0.7)
            seen.reduce((previous, value) => {
                expect(value).toBeGreaterThanOrEqual(previous - 0.001)
                return value
            }, 0)
        })
    }
})
