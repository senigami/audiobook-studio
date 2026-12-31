import { describe, it, expect } from 'vitest';
import { createLiveJobsStore } from '@/store/live-jobs';

describe('LiveJobsStore', () => {
  it('applies studio_job_event updates correctly', () => {
    const store = createLiveJobsStore();
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      progress: 0.5,
      updated_at: 1000,
      scope: 'job'
    });

    const state = store.getState();
    expect(state.eventsById['job1'].progress).toBe(0.5);
    expect(state.eventsById['job1'].status).toBe('running');
  });

  it('does not turn a cancel or progress message into an error', () => {
    const store = createLiveJobsStore();
    store.applyEvent({ type: 'studio_job_event', job_id: 'job1', status: 'running', message: 'Rendering segment 12 of 40', updated_at: 1000, scope: 'job' } as any);
    store.applyEvent({ type: 'studio_job_event', job_id: 'job1', status: 'cancelled', message: 'Cancelled by user', updated_at: 1001, scope: 'job' } as any);
    expect(store.getState().eventsById['job1'].error).toBeUndefined();
    expect(store.getState().eventsById['job1'].message).toBe('Cancelled by user');
  });

  it('still records the message as the error for a failed job', () => {
    const store = createLiveJobsStore();
    store.applyEvent({ type: 'studio_job_event', job_id: 'job2', status: 'failed', message: 'Voice sample missing', updated_at: 1000, scope: 'job' } as any);
    expect(store.getState().eventsById['job2'].error).toBe('Voice sample missing');
  });

  it('keeps render-group context from studio_job_event updates', () => {
    const store = createLiveJobsStore();
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      progress: 0.42,
      updated_at: 1000,
      scope: 'job',
      render_group_count: 3,
      completed_render_groups: 1,
      active_render_group_index: 2,
      total_render_weight: 100,
      completed_render_weight: 40,
      active_render_group_weight: 20,
      grouped_progress: 0.42,
    } as any);

    const state = store.getState();
    expect(state.eventsById['job1']).toMatchObject({
      render_group_count: 3,
      completed_render_groups: 1,
      active_render_group_index: 2,
      total_render_weight: 100,
      completed_render_weight: 40,
      active_render_group_weight: 20,
      grouped_progress: 0.42,
    });
  });

  it('applies job_updated updates correctly via applyJobUpdated', () => {
    const store = createLiveJobsStore();
    store.applyJobUpdated('job1', {
      status: 'running',
      progress: 0.7,
      updated_at: 2000,
      render_group_count: 4,
      completed_render_groups: 2,
      active_render_group_index: 1,
      total_render_weight: 120,
      completed_render_weight: 60,
      active_render_group_weight: 30,
      grouped_progress: 0.7,
    });

    const state = store.getState();
    expect(state.eventsById['job1'].progress).toBe(0.7);
    expect(state.eventsById['job1'].status).toBe('running');
    expect(state.eventsById['job1']).toMatchObject({
      render_group_count: 4,
      completed_render_groups: 2,
      active_render_group_index: 1,
      total_render_weight: 120,
      completed_render_weight: 60,
      active_render_group_weight: 30,
      grouped_progress: 0.7,
    });
  });

  it('prevents stale updates based on updated_at', () => {
    const store = createLiveJobsStore();
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      progress: 0.5,
      updated_at: 1000,
      scope: 'job'
    });

    // Older event arrives
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      progress: 0.3,
      updated_at: 500,
      scope: 'job'
    });

    const state = store.getState();
    expect(state.eventsById['job1'].progress).toBe(0.5); // Preserved
  });

  it('maintains monotonic progress for active jobs', () => {
    const store = createLiveJobsStore();
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      progress: 0.5,
      updated_at: 1000,
      scope: 'job'
    });

    // Newer event with lower progress (regression)
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      progress: 0.4,
      updated_at: 1100,
      scope: 'job'
    });

    const state = store.getState();
    expect(state.eventsById['job1'].progress).toBe(0.5); // Regressed progress ignored
  });

  it('allows progress reset on rollback status (queued/preparing)', () => {
    const store = createLiveJobsStore();
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      progress: 0.5,
      updated_at: 1000,
      scope: 'job'
    });

    // Requeued
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'queued',
      progress: 0,
      updated_at: 1100,
      scope: 'job'
    });

    const state = store.getState();
    expect(state.eventsById['job1'].status).toBe('queued');
    expect(state.eventsById['job1'].progress).toBe(0); // Allowed reset
  });

  it('handles active segment/batch id and progress events and clearing', () => {
    const store = createLiveJobsStore();

    // 1. Initial event sets segment and batch info
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      updated_at: 1000,
      scope: 'segment',
      active_segment_id: 'seg1',
      active_segment_progress: 0.4,
      active_render_batch_id: 'batch1',
      active_render_batch_progress: 0.3,
    } as any);

    let state = store.getState();
    expect(state.eventsById['job1'].active_segment_id).toBe('seg1');
    expect(state.eventsById['job1'].active_segment_progress).toBe(0.4);
    expect(state.eventsById['job1'].active_render_batch_id).toBe('batch1');
    expect(state.eventsById['job1'].active_render_batch_progress).toBe(0.3);

    // 2. Omitted fields in newer event should preserve existing values
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      updated_at: 1100,
      scope: 'segment',
      // active_segment_id/progress omitted
    } as any);

    state = store.getState();
    expect(state.eventsById['job1'].active_segment_id).toBe('seg1');
    expect(state.eventsById['job1'].active_segment_progress).toBe(0.4);

    // 3. Clear fields via null in applyEvent
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      updated_at: 1200,
      scope: 'segment',
      active_segment_id: null,
      active_segment_progress: null,
      active_render_batch_id: null,
      active_render_batch_progress: null,
    } as any);

    state = store.getState();
    expect(state.eventsById['job1'].active_segment_id).toBeNull();
    expect(state.eventsById['job1'].active_segment_progress).toBeNull();
    expect(state.eventsById['job1'].active_render_batch_id).toBeNull();
    expect(state.eventsById['job1'].active_render_batch_progress).toBeNull();

    // 4. Re-set and clear via applyJobUpdated
    store.applyJobUpdated('job1', {
      active_segment_id: 'seg2',
      active_segment_progress: 0.8,
    });
    state = store.getState();
    expect(state.eventsById['job1'].active_segment_id).toBe('seg2');
    expect(state.eventsById['job1'].active_segment_progress).toBe(0.8);

    store.applyJobUpdated('job1', {
      active_segment_id: null,
      active_segment_progress: null,
    });
    state = store.getState();
    expect(state.eventsById['job1'].active_segment_id).toBeNull();
    expect(state.eventsById['job1'].active_segment_progress).toBeNull();
  });

  it('preserves segment classification when a later chapter-scoped update arrives for the same job', () => {
    const store = createLiveJobsStore();

    store.applyJobUpdated('job-segment-scope', {
      status: 'running',
      progress: 0.35,
      updated_at: 1000,
      project_id: 'proj-1',
      chapter_id: 'chap-1',
      classification: 'segment',
      segment_ids: ['seg-1', 'seg-2'],
      active_segment_id: 'seg-1',
      active_segment_progress: 0.35,
    });

    store.applyJobUpdated('job-segment-scope', {
      status: 'running',
      progress: 0.4,
      updated_at: 1001,
      project_id: 'proj-1',
      chapter_id: 'chap-1',
      classification: 'chapter',
    });

    const state = store.getState();
    expect(state.eventsById['job-segment-scope'].classification).toBe('segment');
    expect(state.eventsById['job-segment-scope'].segment_ids).toEqual(['seg-1', 'seg-2']);
    expect(state.eventsById['job-segment-scope'].active_segment_id).toBe('seg-1');
    expect(state.eventsById['job-segment-scope'].active_segment_progress).toBe(0.35);
  });

  it('unifies merge rules: applyJobUpdated enforces monotonic progress and requeued resets', () => {
    const store = createLiveJobsStore();

    // 1. Initial active update
    store.applyJobUpdated('job1', {
      status: 'running',
      progress: 0.5,
      updated_at: 1000,
    });
    expect(store.getState().eventsById['job1'].progress).toBe(0.5);

    // 2. Newer update with lower progress (should be ignored due to monotonic progress rule)
    store.applyJobUpdated('job1', {
      status: 'running',
      progress: 0.4,
      updated_at: 1100,
    });
    expect(store.getState().eventsById['job1'].progress).toBe(0.5);

    // 3. Newer update with rollback status (queued) (should reset progress to 0)
    store.applyJobUpdated('job1', {
      status: 'queued',
      progress: 0,
      updated_at: 1200,
    });
    expect(store.getState().eventsById['job1'].status).toBe('queued');
    expect(store.getState().eventsById['job1'].progress).toBe(0);
  });

  it('preserves last positive chapter eta_seconds across active null-bearing boundary events', () => {
    const store = createLiveJobsStore();
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      updated_at: 1000,
      scope: 'chapter',
      eta_seconds: 45,
    });
    expect(store.getState().eventsById['job1'].eta_seconds).toBe(45);

    // Boundary event with eta_seconds: null (e.g., START_SEGMENT)
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      updated_at: 1100,
      scope: 'chapter',
      eta_seconds: null,
    });
    expect(store.getState().eventsById['job1'].eta_seconds).toBe(45);
  });

  it('does not advance updated_at when an ETA frame does not update the stored ETA', () => {
    const store = createLiveJobsStore();
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      updated_at: 1000,
      scope: 'chapter',
      eta_seconds: 45,
    });
    expect(store.getState().eventsById['job1'].eta_seconds).toBe(45);
    expect(store.getState().eventsById['job1'].updated_at).toBe(1000);

    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      updated_at: 1100,
      scope: 'chapter',
      eta_seconds: 45,
    });
    expect(store.getState().eventsById['job1'].eta_seconds).toBe(45);
    expect(store.getState().eventsById['job1'].updated_at).toBe(1000);
  });

  it('clears eta_seconds when terminal done event arrives with eta_seconds: null', () => {
    const store = createLiveJobsStore();
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      updated_at: 1000,
      scope: 'chapter',
      eta_seconds: 45,
    });
    expect(store.getState().eventsById['job1'].eta_seconds).toBe(45);

    // Terminal done event with eta_seconds: null
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'done',
      updated_at: 1100,
      scope: 'chapter',
      eta_seconds: null,
    });
    expect(store.getState().eventsById['job1'].eta_seconds).toBeNull();
  });

  it('preserves started_at when incoming event carries null started_at', () => {
    const store = createLiveJobsStore();
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      updated_at: 1000,
      scope: 'chapter',
      started_at: 1234567890,
    });
    expect(store.getState().eventsById['job1'].started_at).toBe(1234567890);

    // Event with started_at: null
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'done',
      updated_at: 1100,
      scope: 'chapter',
      started_at: null,
    });
    expect(store.getState().eventsById['job1'].started_at).toBe(1234567890);
  });

  it('preserves eta_updated_at when same eta_seconds arrives with newer generic updated_at', () => {
    const store = createLiveJobsStore();
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      updated_at: 1000,
      scope: 'chapter',
      eta_seconds: 45,
      eta_updated_at: 1000,
    });
    expect(store.getState().eventsById['job1'].eta_seconds).toBe(45);
    expect(store.getState().eventsById['job1'].eta_updated_at).toBe(1000);

    // Same eta_seconds (45), but updated_at is 1010
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      updated_at: 1010,
      scope: 'chapter',
      eta_seconds: 45,
      eta_updated_at: 1010,
    });
    expect(store.getState().eventsById['job1'].eta_seconds).toBe(45);
    expect(store.getState().eventsById['job1'].eta_updated_at).toBe(1000); // Preserved!
  });

  it('preserves confidence from studio_job_event updates and applyJobUpdated', () => {
    const store = createLiveJobsStore();
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      progress: 0.5,
      updated_at: 1000,
      scope: 'job',
      confidence: 0.78
    } as any);

    expect(store.getState().eventsById['job1'].confidence).toBe(0.78);

    store.applyJobUpdated('job1', {
      status: 'running',
      progress: 0.6,
      updated_at: 1100,
      confidence: 0.42
    });

    expect(store.getState().eventsById['job1'].confidence).toBe(0.42);
  });

  it('surfaces indeterminate and loadingElapsedSeconds onto overlay delta from applyEvent', () => {
    const store = createLiveJobsStore();

    // Frame 1: preparing with indeterminate=true and loadingElapsedSeconds=5
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'preparing',
      progress: 0,
      updated_at: 1000,
      scope: 'job',
      indeterminate: true,
      loadingElapsedSeconds: 5,
    } as any);

    const state1 = store.getState();
    expect(state1.eventsById['job1'].indeterminate).toBe(true);
    expect(state1.eventsById['job1'].loadingElapsedSeconds).toBe(5);

    // Frame 2: follow-up without indeterminate (running progress) — flag must update, not stay latched
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      progress: 0.1,
      updated_at: 1100,
      scope: 'job',
      indeterminate: false,
      loadingElapsedSeconds: null,
    } as any);

    const state2 = store.getState();
    expect(state2.eventsById['job1'].indeterminate).toBe(false);
    expect(state2.eventsById['job1'].loadingElapsedSeconds).toBeNull();
  });

  it('surfaces indeterminate and loadingElapsedSeconds onto overlay delta from applyJobUpdated', () => {
    const store = createLiveJobsStore();

    store.applyJobUpdated('job1', {
      status: 'preparing',
      progress: 0,
      updated_at: 1000,
      indeterminate: true,
      loadingElapsedSeconds: 5,
    });

    const state1 = store.getState();
    expect(state1.eventsById['job1'].indeterminate).toBe(true);
    expect(state1.eventsById['job1'].loadingElapsedSeconds).toBe(5);

    // Follow-up without indeterminate — must update
    store.applyJobUpdated('job1', {
      status: 'running',
      progress: 0.1,
      updated_at: 1100,
      indeterminate: false,
      loadingElapsedSeconds: null,
    });

    const state2 = store.getState();
    expect(state2.eventsById['job1'].indeterminate).toBe(false);
    expect(state2.eventsById['job1'].loadingElapsedSeconds).toBeNull();
  });

  // ── W-MIX-LA 004 — scope-gate fix (R-C semantics) ───────────────────────────
  //
  // applyEvent currently only updates active_segment_id when scope === 'segment'
  // (lines 260-263).  The R-C fix: also update active_segment_id when the frame
  // carries a CONCRETE active_segment_id together with a load signal
  // (reason_code === 'LOADING_MODEL' or indeterminate === true), even when
  // scope !== 'segment'.  Never from a stale/absent id; keep explicit-null clear.

  it('[W-MIX-LA-004] scope-gate: chapter-scoped LOADING_MODEL frame with active_segment_id updates store overlay (R1 revert-check)', () => {
    // R1 revert-check: on pre-004 code the scope gate at applyEvent line 262
    // blocks active_segment_id from being set when scope !== 'segment'.
    // Post-fix the gate is relaxed for LOADING_MODEL / indeterminate frames.
    const store = createLiveJobsStore();

    // Seed an initial state (scope=segment, sets active_segment_id=seg-1)
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      progress: 0.06,
      updated_at: 1000,
      scope: 'segment',
      active_segment_id: 'seg-1',
      active_segment_progress: 0.5,
    } as any);

    expect(store.getState().eventsById['job1'].active_segment_id).toBe('seg-1');

    // Now a chapter-scoped LOADING_MODEL frame arrives carrying active_segment_id=seg-2
    // (this is the R-C scenario: scope='chapter' but has a concrete active_segment_id
    // and a load signal).  Pre-fix: scope gate drops the new id.  Post-fix: it is set.
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      progress: 0.06,
      updated_at: 1100,
      scope: 'chapter',
      reason_code: 'LOADING_MODEL',
      indeterminate: true,
      active_segment_id: 'seg-2',
    } as any);

    // Post-fix: active_segment_id must be updated to seg-2
    expect(store.getState().eventsById['job1'].active_segment_id).toBe('seg-2');
    expect(store.getState().eventsById['job1'].indeterminate).toBe(true);
  });

  it('[W-MIX-LA-004] scope-gate: chapter-scoped frame WITHOUT load signal does NOT update active_segment_id (boundary preserved)', () => {
    // Non-load chapter frames must NOT update active_segment_id — only the precise
    // R-C semantics (LOADING_MODEL or indeterminate) unlock the relaxed gate.
    const store = createLiveJobsStore();

    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      progress: 0.3,
      updated_at: 1000,
      scope: 'segment',
      active_segment_id: 'seg-1',
      active_segment_progress: 0.3,
    } as any);

    expect(store.getState().eventsById['job1'].active_segment_id).toBe('seg-1');

    // A chapter-scoped frame WITHOUT a load signal (normal chapter progress update)
    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      progress: 0.4,
      updated_at: 1100,
      scope: 'chapter',
      // No reason_code === 'LOADING_MODEL' and no indeterminate
      active_segment_id: 'seg-new',  // should be ignored by the gate
    } as any);

    // active_segment_id must NOT change
    expect(store.getState().eventsById['job1'].active_segment_id).toBe('seg-1');
  });

  it('[W-MIX-LA-004] scope-gate: explicit null always clears active_segment_id regardless of scope', () => {
    // Keep the existing explicit-null clear behaviour (from any scope).
    const store = createLiveJobsStore();

    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      progress: 0.5,
      updated_at: 1000,
      scope: 'segment',
      active_segment_id: 'seg-x',
    } as any);

    expect(store.getState().eventsById['job1'].active_segment_id).toBe('seg-x');

    store.applyEvent({
      type: 'studio_job_event',
      job_id: 'job1',
      status: 'running',
      progress: 0.5,
      updated_at: 1100,
      scope: 'chapter',        // non-segment scope
      active_segment_id: null, // explicit null — must clear
    } as any);

    expect(store.getState().eventsById['job1'].active_segment_id).toBeNull();
  });
});
