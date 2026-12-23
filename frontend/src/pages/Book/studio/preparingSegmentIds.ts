/** Live map entries; only `phase` is read, and its value may be any phase string. */
type ActiveSegmentsMap = Record<string, { phase: string }>;

export interface PreparingSegmentIdsInput {
  /** A render for this chapter is live (or its completion handoff is still playing). */
  renderLive: boolean;
  activeSegmentsMap: ActiveSegmentsMap | undefined;
  /** Legacy single-segment path: the job says it is loading or waiting on a segment. */
  activeJobPreparing: boolean;
  activeSegmentId: string | null;
  activeBatchSegmentIds: ReadonlySet<string>;
  /** Adds every span of the render batch a map entry leads. */
  expandToBatchSpanIds: (segmentId: string, into: Set<string>) => void;
}

/**
 * The spans that pulse as "preparing" in the script.
 *
 * Only a live render prepares anything. A finished job can still carry a
 * `preparing` map entry written before the backend cleanup, and the editor picks finished jobs
 * too, so without the `renderLive` gate a line that rendered fine kept pulsing,
 * even after a reload.
 */
export function selectPreparingSegmentIds({
  renderLive,
  activeSegmentsMap,
  activeJobPreparing,
  activeSegmentId,
  activeBatchSegmentIds,
  expandToBatchSpanIds,
}: PreparingSegmentIdsInput): Set<string> {
  const ids = new Set<string>();
  if (!renderLive) return ids;
  // W-PAR 006: with a map present, each entry's own `phase` decides preparing
  // vs rendering, never keyed off START_SEGMENT/presence alone.
  if (activeSegmentsMap) {
    for (const [segId, entry] of Object.entries(activeSegmentsMap)) {
      if (entry.phase === 'preparing') expandToBatchSpanIds(segId, ids);
    }
    return ids;
  }
  if (!activeJobPreparing || !activeSegmentId) return ids;
  ids.add(activeSegmentId);
  for (const id of activeBatchSegmentIds) ids.add(id);
  return ids;
}
