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
})
