import { describe, expect, it } from 'vitest';
import { selectPreparingSegmentIds } from '@/pages/Book/studio/preparingSegmentIds';

// #562: a finished single-line generate kept `{seg: preparing}` in its map, and
// the editor picks finished jobs too, so the rendered line kept pulsing.
const staleMap = {
  'seg-9': { phase: 'preparing' as const, progress: 0, eta_seconds: null, reason_code: 'SEGMENT_PENDING' },
};
const expandToBatchSpanIds = (segId: string, into: Set<string>) => {
  into.add(segId);
};

describe('selectPreparingSegmentIds', () => {
  it('pulses nothing when the job that carries a preparing entry has finished', () => {
    const ids = selectPreparingSegmentIds({
      renderLive: false,
      activeSegmentsMap: staleMap,
      activeJobPreparing: false,
      activeSegmentId: null,
      activeBatchSegmentIds: new Set(),
      expandToBatchSpanIds,
    });

    expect([...ids]).toEqual([]);
  });

  it('still pulses a preparing segment while the render is live', () => {
    const ids = selectPreparingSegmentIds({
      renderLive: true,
      activeSegmentsMap: staleMap,
      activeJobPreparing: false,
      activeSegmentId: null,
      activeBatchSegmentIds: new Set(),
      expandToBatchSpanIds,
    });

    expect([...ids]).toEqual(['seg-9']);
  });

  it('keeps the single-segment path for a live job with no map', () => {
    const ids = selectPreparingSegmentIds({
      renderLive: true,
      activeSegmentsMap: undefined,
      activeJobPreparing: true,
      activeSegmentId: 'seg-1',
      activeBatchSegmentIds: new Set(['seg-1', 'seg-2']),
      expandToBatchSpanIds,
    });

    expect([...ids].sort()).toEqual(['seg-1', 'seg-2']);
  });
});
