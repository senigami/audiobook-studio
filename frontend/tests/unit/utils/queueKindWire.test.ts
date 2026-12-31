import { describe, it, expect } from 'vitest';
import { adaptEventToJobUpdates } from '@/utils/jobEventAdapters';
import { createLiveJobsStore } from '@/store/live-jobs';
import { createHydrationCoordinator } from '@/api/hydration';

// #337: a gateway job's queue.items frame carries kind=api_synthesis and the
// real engine id. The kind must survive adapter -> store -> overlay row, since
// a gateway job has no processing_queue row and is shown from the overlay.
const gatewayFrame = {
  type: 'studio_event',
  version: 1,
  topic: 'queue.items',
  eventKind: 'queue_item_status',
  source: 'app.orchestration.progress.service.publish',
  emittedAt: 1710000001,
  pluginId: null,
  ids: { projectId: null, chapterId: null, jobId: 'api-1', segmentId: null },
  jobId: 'api-1',
  projectId: null,
  chapterId: null,
  payload: {
    status: 'done',
    progress: 1,
    etaSeconds: null,
    message: null,
    reasonCode: null,
    classification: 'job',
    changedFields: null,
    paused: null,
    hasSegmentSupport: false,
    confidence: 1,
    startedAt: 1710000000,
    completedAt: 1710000001,
    customTitle: null,
    engine: 'xtts',
    kind: 'api_synthesis',
    producedAudioLength: null,
    producedChars: null,
    producedSegmentCount: null,
  },
};

describe('queue.items kind on the wire (#337)', () => {
  it('carries kind and the real engine from the frame to the overlay row', () => {
    const updates = adaptEventToJobUpdates(gatewayFrame);
    expect(updates.kind).toBe('api_synthesis');
    expect(updates.engine).toBe('xtts');

    const store = createLiveJobsStore();
    store.applyJobUpdated('api-1', updates);
    expect(store.getState().eventsById['api-1']).toMatchObject({ kind: 'api_synthesis', engine: 'xtts' });

    const coordinator = createHydrationCoordinator();
    const merged = coordinator.mergeQueueWithOverlays(coordinator.createSnapshot([]), store.getState(), 1710000002 * 1000);
    const row = merged.find(item => item.id === 'api-1');
    expect(row?.kind).toBe('api_synthesis');
    expect(row?.engine).toBe('xtts');
  });
});
