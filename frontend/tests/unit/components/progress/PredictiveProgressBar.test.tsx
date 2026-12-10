import { render } from '@testing-library/react'
import { PredictiveProgressBar } from '@/components/progress/PredictiveProgressBar/PredictiveProgressBar'
import { getProgressInfo } from '@/components/progress/PredictiveProgressBar/predictiveProgressBarHelpers'
import { describe, it, expect } from 'vitest'

// W-MIX-LA 004 (REOPENED): status:'running' + indeterminate:true must pulse,
// not run the 120s predictive lane.
// R1 revert-check: these tests fail on pre-fix code (which only gates on
// status==='preparing') and must pass after the fix.
describe('PredictiveProgressBar — indeterminate prop honors mid-chapter model load', () => {
    // Pure helper test: getProgressInfo should return indeterminate:true when
    // preparingIndeterminate is true regardless of presentationState.
    it('getProgressInfo returns indeterminate:true when preparingIndeterminate=true (status=running)', () => {
        const result = getProgressInfo({
            presentationState: 'running',
            preparingIndeterminate: true,
            displayProgress: 0.18, // would be ~18% if lane were running
        })
        expect(result.indeterminate).toBe(true)
        expect(result.localProgress).toBe(0)
    })

    // Component render test: status:'running' + indeterminate:true → pending class, no creping lane.
    // R1: without the indeterminate prop being honored, the bar renders with no progress-bar-pending
    // class (preparingIndeterminate=false → indeterminateClassName is undefined).
    it('renders progress-bar-pending class when status=running and indeterminate=true', () => {
        const { container } = render(
            <PredictiveProgressBar
                progress={0.18}
                status="running"
                indeterminate={true}
                etaSeconds={51}
                showEta={true}
                label="Segment"
                allowBackwardProgress={false}
            />
        )
        // Must show the preparing-pulse CSS class, NOT the breathe/running animation.
        expect(container.querySelector('.progress-bar-pending')).toBeTruthy()
        // A positive ETA wins over busyStatusText in all non-terminal states (I10 amended).
        // Even while indeterminate, etaSeconds=51 → countdown IS shown (spec §2.6 v1.8.0).
        const barText = container.textContent ?? ''
        expect(/ETA/.test(barText)).toBe(true)
    })
})
