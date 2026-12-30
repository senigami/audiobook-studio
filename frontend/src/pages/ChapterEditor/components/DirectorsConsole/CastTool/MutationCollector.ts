import { api } from '@/api';
import type { ScriptAssignment, ScriptRangeAssignment, ScriptSpan, ScriptViewResponse } from '@/types';
import { matchRange, paintedAt, wholeLine, type PaintedAt } from './rangeByPosition';

/**
 * Serializes Cast's assignment writes for one chapter.
 *
 * Every write carries the chapter's base_revision_id and the server answers
 * with a new one, so two writes in flight at once always 409 the second.
 * The collector keeps exactly one request in flight: paints made while a
 * request is out wait in a queue, and the next request is sent with the
 * revision the previous response returned. Plain assignments that queue up
 * back to back go out as one batched request; a range assignment always goes
 * alone, because it splits segments and later entries may depend on the
 * split having happened in order.
 *
 * A write that fails is never sent again: the chapter is read back, and what
 * still waits is matched to those lines.
 *
 * Optimistic UI is the caller's job (it paints before enqueueing). The
 * collector only owns timing and revision handoff.
 */

export interface MutationCollectorCallbacks {
  /** The latest known base_revision_id. */
  getRevisionId: () => string | null;
  /** Called after every successful request with the new revision. */
  adoptRevision: (revisionId: string | null) => void;
  /**
   * Called after a successful request. `settled` is true when nothing else is
   * queued, i.e. this response reflects every paint made so far; callers
   * apply the server state only then, so queued optimistic paints are not
   * briefly undone by an intermediate response.
   */
  onFlushSuccess: (result: ScriptViewResponse, settled: boolean) => void;
  onConflict: () => void;
  /** `lost` is the words of every paint in this run that could not be saved. */
  onError: (error: unknown, lost: string[]) => void;
  /** Show the chapter as the server has it; resolves to its lines, or null if unreadable. */
  reload: () => Promise<ScriptSpan[] | null>;
}

type QueueEntry =
  | { kind: 'assign'; assignment: ScriptAssignment; lines: { id: string; painted: PaintedAt | null }[] }
  | { kind: 'range'; range: ScriptRangeAssignment; painted: PaintedAt | null };

function wordsOf(entry: QueueEntry): string[] {
  const painted = entry.kind === 'range' ? [entry.painted] : entry.lines.map((line) => line.painted);
  return painted.flatMap((p) => (p ? [p.text] : []));
}

/** True when every line of a whole-line paint is still the line the person painted. */
function unmoved(entry: Extract<QueueEntry, { kind: 'assign' }>, spans: ScriptSpan[] | null): boolean {
  return !spans || entry.lines.every(({ id, painted }) => (
    !painted || spans.find((span) => span.id === id)?.text === painted.startText
  ));
}

/** Held drags flush on this cadence; discrete clicks flush at once. */
const DEFAULT_FLUSH_INTERVAL_MS = 120;

export class MutationCollector {
  private queue: QueueEntry[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private draining: Promise<ScriptViewResponse | undefined> | null = null;
  /** A save failed, so what is on screen may not be what the server has. */
  private stale = false;

  private chapterId: string;
  private callbacks: MutationCollectorCallbacks;
  private readonly flushIntervalMs: number;

  constructor(chapterId: string, callbacks: MutationCollectorCallbacks, flushIntervalMs: number = DEFAULT_FLUSH_INTERVAL_MS) {
    this.chapterId = chapterId;
    this.callbacks = callbacks;
    this.flushIntervalMs = flushIntervalMs;
  }

  /** Refresh the chapter and callbacks without losing anything queued. */
  configure(chapterId: string, callbacks: MutationCollectorCallbacks): void {
    if (chapterId !== this.chapterId) {
      // A queue built against another chapter's spans must never be sent here.
      this.clear();
    }
    this.chapterId = chapterId;
    this.callbacks = callbacks;
  }

  /** `spans` are the lines the person painted on, so the words can be found again if lines move. */
  enqueueAssign(assignment: ScriptAssignment, spans: ScriptSpan[] = []): void {
    const lines = assignment.span_ids.map((id) => ({ id, painted: paintedAt(wholeLine(id, spans), spans) }));
    this.queue.push({ kind: 'assign', assignment, lines });
    this.scheduleFlush();
  }

  enqueueRangeAssign(range: ScriptRangeAssignment, spans: ScriptSpan[] = []): void {
    this.queue.push({ kind: 'range', range, painted: paintedAt(range, spans) });
    this.scheduleFlush();
  }

  get pending(): number {
    return this.queue.length;
  }

  get busy(): boolean {
    return this.draining !== null;
  }

  /**
   * Send everything queued, one request at a time. Resolves once the queue is
   * empty, including entries enqueued while this flush was running. Calling
   * it again while a flush runs joins that flush instead of starting a second
   * request.
   */
  flush(): Promise<ScriptViewResponse | undefined> {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (!this.draining) {
      if (this.queue.length === 0) return Promise.resolve(undefined);
      this.draining = this.drain().finally(() => {
        this.draining = null;
      });
    }
    return this.draining;
  }

  /** Drop anything queued (chapter switch or unmount). In-flight work finishes. */
  clear(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    this.queue = [];
    this.stale = false;
  }

  private scheduleFlush(): void {
    if (this.flushTimer || this.draining) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, this.flushIntervalMs);
  }

  /**
   * The next request, matched to the newest lines. `missed` is a paint whose
   * words are no longer there.
   */
  private takeBatch(spans: ScriptSpan[] | null) {
    const taken: QueueEntry[] = [];
    const assignments: ScriptAssignment[] = [];
    let first = this.queue[0];
    if (first.kind === 'assign' && !unmoved(first, spans)) {
      // Its lines were split or merged: send it by position, a line at a time.
      const { span_ids: _ids, ...voice } = first.assignment;
      this.queue.splice(0, 1, ...first.lines.map(({ id, painted }): QueueEntry => (
        { kind: 'range', range: { ...wholeLine(id, []), ...voice }, painted }
      )));
      first = this.queue[0];
    }
    if (first.kind === 'range') {
      this.queue.shift();
      taken.push(first);
      const range = spans && first.painted ? matchRange(first.range, first.painted, spans) : first.range;
      return { taken, missed: !range, body: { assignments, range_assignments: range ? [range] : [] } };
    }
    while (this.queue.length > 0) {
      const entry = this.queue[0];
      if (entry.kind !== 'assign' || !unmoved(entry, spans)) break;
      this.queue.shift();
      taken.push(entry);
      assignments.push(entry.assignment);
    }
    return { taken, missed: false, body: { assignments, range_assignments: [] as ScriptRangeAssignment[] } };
  }

  private async drain(): Promise<ScriptViewResponse | undefined> {
    let latest: ScriptViewResponse | undefined;
    // The newest lines known to this run; null until a response or reload.
    let spans: ScriptSpan[] | null = null;
    const lost: string[] = [];
    while (this.queue.length > 0 || this.stale) {
      const chapterId = this.chapterId;
      if (this.stale) {
        spans = await this.callbacks.reload();
        if (chapterId !== this.chapterId) return;
        if (!spans) {
          // Nothing can be matched against lines we cannot read.
          if (this.queue.length > 0) {
            lost.push(...this.queue.flatMap(wordsOf));
            this.queue = [];
            this.callbacks.onError(null, lost);
          }
          break;
        }
        this.stale = false;
        continue;
      }
      const { taken, missed, body } = this.takeBatch(spans);
      if (missed) {
        this.stale = true;
        lost.push(...taken.flatMap(wordsOf));
        this.callbacks.onError(null, lost);
        continue;
      }
      try {
        const result = await api.saveScriptAssignments(chapterId, {
          base_revision_id: this.callbacks.getRevisionId(),
          ...body,
        });
        if (chapterId !== this.chapterId) return;
        latest = result;
        spans = result.spans;
        this.callbacks.adoptRevision(result.base_revision_id);
        this.callbacks.onFlushSuccess(result, this.queue.length === 0);
      } catch (error) {
        if (chapterId !== this.chapterId) return;
        this.stale = true;
        // A newer revision names the server's one; any other 409 is a refusal
        // with its own message.
        const refused = error as { status?: number; message?: string; base_revision_id?: string } | null;
        if (refused?.status === 409 && refused.base_revision_id !== undefined) {
          this.callbacks.onConflict();
        } else {
          if (!(refused?.status === 409 && refused.message)) lost.push(...taken.flatMap(wordsOf));
          this.callbacks.onError(error, lost);
        }
      }
    }
    return latest;
  }
}
