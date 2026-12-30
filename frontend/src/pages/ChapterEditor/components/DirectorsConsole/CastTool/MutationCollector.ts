import { api } from '@/api';
import type { ScriptAssignment, ScriptRangeAssignment, ScriptSpan, ScriptViewResponse } from '@/types';
import { supersede, type PaintEntry } from './keptPaints';
import { matchRange, paintedAt } from './rangeByPosition';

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
  /** `words` is set for a waiting paint whose words can no longer be found. */
  onError: (error: unknown, words?: string) => void;
  /** Newer paints have replaced every write that was waiting to be sent again. */
  onNothingUnsent?: () => void;
}

/** Held drags flush on this cadence; discrete clicks flush at once. */
const DEFAULT_FLUSH_INTERVAL_MS = 120;

export class MutationCollector {
  private queue: PaintEntry[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private draining: Promise<ScriptViewResponse | undefined> | null = null;
  /** Writes the server never took, kept until they are sent again or the chapter changes. */
  private unsent: PaintEntry[] = [];
  /** The lines a retry is matched against, until a response brings newer ones. */
  private retrySpans: ScriptSpan[] | null = null;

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

  enqueueAssign(assignment: ScriptAssignment, spans: ScriptSpan[] = []): void {
    this.enqueue({ kind: 'assign', assignment, spans });
  }

  /** `spans` are the lines the person painted on, so the words can be found again after a split. */
  enqueueRangeAssign(range: ScriptRangeAssignment, spans: ScriptSpan[] = []): void {
    this.enqueue({ kind: 'range', range, painted: paintedAt(range, spans), spans });
  }

  private enqueue(entry: PaintEntry): void {
    if (this.unsent.length > 0) {
      this.unsent = supersede(this.unsent, entry);
      if (this.unsent.length === 0) this.callbacks.onNothingUnsent?.();
    }
    this.queue.push(entry);
    this.scheduleFlush();
  }

  get hasUnsent(): boolean {
    return this.unsent.length > 0;
  }

  /** Send the writes that failed again, matched to the lines as they are now. */
  retry(spans: ScriptSpan[]): Promise<ScriptViewResponse | undefined> {
    if (this.unsent.length === 0) return Promise.resolve(undefined);
    this.queue.unshift(...this.unsent);
    this.unsent = [];
    this.retrySpans = spans;
    return this.flush();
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
    this.unsent = [];
  }

  private scheduleFlush(): void {
    if (this.flushTimer || this.draining) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, this.flushIntervalMs);
  }

  /** The next request, or null for a waiting paint whose words can no longer be found. */
  private takeBatch(newest: ScriptSpan[] | null, taken: PaintEntry[]): { assignments: ScriptAssignment[]; range_assignments: ScriptRangeAssignment[] } | null {
    const first = this.queue[0];
    if (first.kind === 'range') {
      this.queue.shift();
      taken.push(first);
      const range = newest && first.painted ? matchRange(first.range, first.painted, newest) : first.range;
      return range && { assignments: [], range_assignments: [range] };
    }
    const assignments: ScriptAssignment[] = [];
    while (this.queue.length > 0 && this.queue[0].kind === 'assign') {
      const entry = this.queue.shift() as Extract<PaintEntry, { kind: 'assign' }>;
      taken.push(entry);
      assignments.push(entry.assignment);
    }
    return { assignments, range_assignments: [] };
  }

  private async drain(): Promise<ScriptViewResponse | undefined> {
    let latest: ScriptViewResponse | undefined;
    while (this.queue.length > 0) {
      const chapterId = this.chapterId;
      const taken: PaintEntry[] = [];
      const batch = this.takeBatch(latest?.spans ?? this.retrySpans, taken);
      if (!batch) {
        const [lost] = taken;
        this.callbacks.onError(
          new Error('A waiting paint no longer matches the chapter text.'),
          lost.kind === 'range' ? lost.painted?.text : undefined,
        );
        continue;
      }
      try {
        const result = await api.saveScriptAssignments(chapterId, {
          base_revision_id: this.callbacks.getRevisionId(),
          ...batch,
        });
        if (chapterId !== this.chapterId) return;
        latest = result;
        this.callbacks.adoptRevision(result.base_revision_id);
        this.callbacks.onFlushSuccess(result, this.queue.length === 0);
      } catch (error) {
        // Whatever is still queued was painted on top of the state that just
        // failed; sending it now would only fail the same way. It is kept so
        // the person can send it again, unless the server refused (409):
        // that would be refused again, or would overwrite the newer copy.
        const refused = error as { status?: number; base_revision_id?: string } | null;
        if (refused?.status !== 409) {
          for (const entry of [...taken, ...this.queue]) {
            this.unsent = [...supersede(this.unsent, entry), entry];
          }
        }
        this.queue = [];
        // A newer revision names the server's one; any other 409 is a refusal
        // with its own message.
        if (refused?.status === 409 && refused.base_revision_id !== undefined) {
          this.callbacks.onConflict();
        } else {
          this.callbacks.onError(error);
        }
        return;
      }
    }
    this.retrySpans = null;
    return latest;
  }
}
