import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { MutationCollector, type MutationCollectorCallbacks } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/MutationCollector';
import type { ScriptAssignmentsUpdate, ScriptSpan, ScriptViewResponse } from '@/types';

// Only the network boundary is mocked (R2).
vi.mock('@/api', () => ({
  api: { saveScriptAssignments: vi.fn() },
}));

const save = vi.mocked(api.saveScriptAssignments);

function viewAt(revision: string): ScriptViewResponse {
  return { chapter_id: 'ch-1', base_revision_id: revision, paragraphs: [], spans: [], render_batches: [], audio_groups: [] } as ScriptViewResponse;
}

function conflict(): Error {
  return Object.assign(new Error('Revision mismatch'), { status: 409, base_revision_id: 'rev-server' });
}

/**
 * A fake server with the real contract: every accepted write moves the
 * revision on, a write carrying any other revision is a 409, and responses
 * arrive later (on a macrotask), so overlapping requests are possible.
 */
function installServer() {
  let revision = 0;
  let inFlight = 0;
  let maxInFlight = 0;
  const received: ScriptAssignmentsUpdate[] = [];
  save.mockImplementation((_chapterId, payload) => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    received.push(payload);
    const sentRevision = payload.base_revision_id;
    return new Promise((resolve, reject) => {
      setTimeout(() => {
        inFlight -= 1;
        if (sentRevision !== `rev-${revision}`) {
          reject(conflict());
          return;
        }
        revision += 1;
        resolve(viewAt(`rev-${revision}`));
      }, 5);
    });
  });
  return { received, maxInFlight: () => maxInFlight, revision: () => revision };
}

function makeCallbacks(start = 'rev-0') {
  let revision: string | null = start;
  const callbacks = {
    getRevisionId: vi.fn(() => revision),
    adoptRevision: vi.fn((next: string | null) => { revision = next; }),
    onFlushSuccess: vi.fn(),
    onConflict: vi.fn(),
    onError: vi.fn(),
  } satisfies MutationCollectorCallbacks;
  return callbacks;
}

describe('MutationCollector', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('treats a 409 without a server revision as a refusal, not a conflict', async () => {
    const refusal = Object.assign(new Error('This line no longer matches the chapter text.'), { status: 409 });
    save.mockRejectedValueOnce(refusal);
    const callbacks = makeCallbacks();
    const collector = new MutationCollector('ch-1', callbacks);

    collector.enqueueAssign({ span_ids: ['span-0'], character_id: 'char-A', speaker_profile_name: null });
    await collector.flush();

    expect(callbacks.onError).toHaveBeenCalledWith(refusal);
    expect(callbacks.onConflict).not.toHaveBeenCalled();
  });

  it('painting ten sentences quickly never 409s: one request in flight, each adopting the returned revision', async () => {
    const server = installServer();
    const callbacks = makeCallbacks();
    const collector = new MutationCollector('ch-1', callbacks);

    // Ten clicks, each a gesture end, none waiting for the previous write.
    const flushes = Array.from({ length: 10 }, (_, i) => {
      collector.enqueueAssign({ span_ids: [`span-${i}`], character_id: 'char-A', speaker_profile_name: null });
      return collector.flush();
    });
    await vi.runAllTimersAsync();
    await Promise.all(flushes);

    expect(callbacks.onConflict).not.toHaveBeenCalled();
    expect(callbacks.onError).not.toHaveBeenCalled();
    expect(server.maxInFlight()).toBe(1);
    const sentSpanIds = server.received.flatMap((payload) => payload.assignments.flatMap((a) => a.span_ids));
    expect(sentSpanIds).toEqual(Array.from({ length: 10 }, (_, i) => `span-${i}`));
    // Every request after the first carries the revision the one before returned.
    server.received.forEach((payload, index) => {
      expect(payload.base_revision_id).toBe(`rev-${index}`);
    });
    expect(callbacks.onFlushSuccess).toHaveBeenLastCalledWith(expect.objectContaining({ base_revision_id: `rev-${server.revision()}` }), true);
  });

  it('enqueue then flush sends exactly one request with one entry', async () => {
    save.mockResolvedValueOnce(viewAt('rev-1'));
    const callbacks = makeCallbacks();
    const collector = new MutationCollector('ch-1', callbacks);
    collector.enqueueAssign({ span_ids: ['span-1'], character_id: 'char-A', speaker_profile_name: 'Natural' });
    await collector.flush();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('ch-1', {
      base_revision_id: 'rev-0',
      assignments: [{ span_ids: ['span-1'], character_id: 'char-A', speaker_profile_name: 'Natural' }],
      range_assignments: [],
    });
    expect(callbacks.adoptRevision).toHaveBeenCalledWith('rev-1');
    expect(callbacks.onFlushSuccess).toHaveBeenCalledWith(expect.anything(), true);
  });

  it('batches assignments queued before the timer fires into one request', async () => {
    save.mockResolvedValue(viewAt('rev-1'));
    const collector = new MutationCollector('ch-1', makeCallbacks());
    collector.enqueueAssign({ span_ids: ['a'], character_id: 'c', speaker_profile_name: null });
    collector.enqueueAssign({ span_ids: ['b'], character_id: 'c', speaker_profile_name: null });
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(120);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][1].assignments).toHaveLength(2);
  });

  it('sends a range assignment on its own, never merged with plain assignments', async () => {
    save.mockResolvedValueOnce(viewAt('rev-1')).mockResolvedValueOnce(viewAt('rev-2'));
    const collector = new MutationCollector('ch-1', makeCallbacks());
    const range = { start_span_id: 'a', start_offset: 0, end_span_id: 'a', end_offset: 4, character_id: 'c' };
    collector.enqueueRangeAssign(range);
    collector.enqueueAssign({ span_ids: ['b'], character_id: 'c', speaker_profile_name: null });
    await collector.flush();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[0][1]).toMatchObject({ assignments: [], range_assignments: [range], base_revision_id: 'rev-0' });
    expect(save.mock.calls[1][1]).toMatchObject({ assignments: [{ span_ids: ['b'] }], range_assignments: [], base_revision_id: 'rev-1' });
  });

  it('a 409 calls onConflict once and drops what was queued behind it', async () => {
    save.mockRejectedValueOnce(conflict());
    const callbacks = makeCallbacks();
    const collector = new MutationCollector('ch-1', callbacks);
    collector.enqueueRangeAssign({ start_span_id: 'a', start_offset: 0, end_span_id: 'a', end_offset: 1 });
    collector.enqueueAssign({ span_ids: ['b'] });
    await collector.flush();
    expect(callbacks.onConflict).toHaveBeenCalledTimes(1);
    expect(callbacks.onError).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledTimes(1);
    expect(collector.pending).toBe(0);
  });

  it('any other failure calls onError, not onConflict', async () => {
    save.mockRejectedValueOnce(new Error('boom'));
    const callbacks = makeCallbacks();
    const collector = new MutationCollector('ch-1', callbacks);
    collector.enqueueAssign({ span_ids: ['a'] });
    await collector.flush();
    expect(callbacks.onError).toHaveBeenCalledTimes(1);
    expect(callbacks.onConflict).not.toHaveBeenCalled();
  });

  it('flush on an empty queue sends nothing', async () => {
    const collector = new MutationCollector('ch-1', makeCallbacks());
    await collector.flush();
    expect(save).not.toHaveBeenCalled();
  });

  it('switching chapter drops a queue built against the old chapter', async () => {
    const callbacks = makeCallbacks();
    const collector = new MutationCollector('ch-1', callbacks);
    collector.enqueueAssign({ span_ids: ['a'] });
    collector.configure('ch-2', callbacks);
    await collector.flush();
    expect(save).not.toHaveBeenCalled();
  });

  const line = (id: string, order_index: number, text: string) => ({ id, order_index, text }) as ScriptSpan;
  const word = (id: string, start: number, end: number) => ({
    start_span_id: id, start_offset: start, end_span_id: id, end_offset: end, character_id: 'char-A',
  });

  it('finds a waiting paint by its words after the first paint split the line', async () => {
    const before = [line('a', 0, '🌙 one two three')];
    const after = [line('a', 0, '🌙'), line('b', 1, 'one'), line('c', 2, 'two three')];
    save.mockResolvedValueOnce({ ...viewAt('rev-1'), spans: after }).mockResolvedValueOnce(viewAt('rev-2'));
    const callbacks = makeCallbacks();
    const collector = new MutationCollector('ch-1', callbacks);

    collector.enqueueRangeAssign(word('a', 2, 5), before);
    collector.enqueueRangeAssign(word('a', 10, 15), before);
    await collector.flush();

    expect(save.mock.calls[1][1].range_assignments).toEqual([word('c', 4, 9)]);
    expect(callbacks.onError).not.toHaveBeenCalled();
  });

  it('shows the save error for a waiting paint whose words are gone', async () => {
    const before = [line('a', 0, 'one two')];
    save.mockResolvedValueOnce({ ...viewAt('rev-1'), spans: [line('z', 0, 'something else')] });
    const callbacks = makeCallbacks();
    const collector = new MutationCollector('ch-1', callbacks);

    collector.enqueueRangeAssign(word('a', 0, 3), before);
    collector.enqueueRangeAssign(word('a', 4, 7), before);
    await collector.flush();

    expect(save).toHaveBeenCalledTimes(1);
    expect(callbacks.onError).toHaveBeenCalledTimes(1);
  });

  it('keeps the writes a failed save never delivered and sends them again', async () => {
    const before = [line('a', 0, 'one two')];
    save.mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 500 }))
      .mockResolvedValueOnce({ ...viewAt('rev-1'), spans: before })
      .mockResolvedValueOnce(viewAt('rev-2'));
    const callbacks = makeCallbacks();
    const collector = new MutationCollector('ch-1', callbacks);

    collector.enqueueRangeAssign(word('a', 0, 3), before);
    collector.enqueueRangeAssign(word('a', 4, 7), before);
    await collector.flush();
    await collector.retry(before);

    expect(save.mock.calls.slice(1).map((call) => call[1].range_assignments)).toEqual([[word('a', 0, 3)], [word('a', 4, 7)]]);
  });

  it('names the painted words it could not find again', async () => {
    const before = [line('a', 0, 'the harbour quiet')];
    save.mockResolvedValueOnce({ ...viewAt('rev-1'), spans: [line('z', 0, 'other words')] });
    const callbacks = makeCallbacks();
    const collector = new MutationCollector('ch-1', callbacks);

    collector.enqueueRangeAssign(word('a', 0, 3), before);
    collector.enqueueRangeAssign(word('a', 4, 17), before);
    await collector.flush();

    expect(callbacks.onError.mock.calls[0][1]).toBe('harbour quiet');
  });
});
