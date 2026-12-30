import { api } from '@/api';
import type { ScriptAssignment, ScriptRangeAssignment, ScriptSpan, ScriptViewResponse } from '@/types';
import { firstPiece, matchRange, paintedAt, wholeLine, type PaintedAt } from './rangeByPosition';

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
 * still waits is matched to those lines. After a revision conflict nothing
 * waiting is sent at all, so another tab's change is not painted over.
 *
 * A cue change changes only the cue: once lines may have changed, it goes to
 * each current line under its words with that line's own voice.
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
   * briefly undone by an intermediate response. `afterFailure` is true when a
   * paint made since the last failed save was in this request.
   */
  onFlushSuccess: (result: ScriptViewResponse, settled: boolean, afterFailure: boolean) => void;
  onConflict: () => void;
  /** `lost` is every paint in this run that could not be saved. */
  onError: (error: unknown, lost: LostPaint[]) => void;
  /** Show the chapter as the server has it; resolves to its lines, or null if unreadable. */
  reload: () => Promise<ScriptSpan[] | null>;
}

/** A paint that was not saved: its words, and whether it was a cue change. */
export interface LostPaint {
  words: string;
  cue: boolean;
}

type Body = { assignments: ScriptAssignment[]; range_assignments: ScriptRangeAssignment[] };

/** `made` counts paints in the order the person made them. */
type QueueEntry = { made: number } & (
  | { kind: 'assign'; assignment: ScriptAssignment; lines: { id: string; painted: PaintedAt | null }[] }
  | { kind: 'range'; range: ScriptRangeAssignment; painted: PaintedAt | null }
  /** `asMade` is what the person saw; `parts` is the words still to be sent by position. */
  | { kind: 'cue'; asMade: Body; data: ScriptAssignment['performance_data']; parts: PaintedAt[] }
);

function lostOf(entry: QueueEntry): LostPaint[] {
  const painted = entry.kind === 'range' ? [entry.painted]
    : entry.kind === 'cue' ? entry.parts
      : entry.lines.map((line) => line.painted);
  return painted.flatMap((p) => (p ? [{ words: p.text, cue: entry.kind === 'cue' }] : []));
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
  private made = 0;
  private madeAtFailure = 0;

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

  /**
   * `spans` are the lines the person painted on, so the words can be found
   * again if lines move. `cueOnly` leaves every voice as it is.
   */
  enqueueAssign(assignment: ScriptAssignment, spans: ScriptSpan[] = [], cueOnly = false): void {
    const lines = assignment.span_ids.map((id) => ({ id, painted: paintedAt(wholeLine(id, spans), spans) }));
    this.enqueue(cueOnly
      ? {
        kind: 'cue', made: ++this.made, asMade: { assignments: [assignment], range_assignments: [] },
        data: assignment.performance_data, parts: lines.flatMap(({ painted }) => painted ?? []),
      }
      : { kind: 'assign', made: ++this.made, assignment, lines });
  }

  enqueueRangeAssign(range: ScriptRangeAssignment, spans: ScriptSpan[] = [], cueOnly = false): void {
    const painted = paintedAt(range, spans);
    this.enqueue(cueOnly
      ? {
        kind: 'cue', made: ++this.made, asMade: { assignments: [], range_assignments: [range] },
        data: range.performance_data, parts: painted ? [painted] : [],
      }
      : { kind: 'range', made: ++this.made, range, painted });
  }

  private enqueue(entry: QueueEntry): void {
    this.queue.push(entry);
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
   * The next request, matched to the newest lines (null while the person's
   * own view is the newest). `missed` is a paint whose words are gone.
   */
  private takeBatch(spans: ScriptSpan[] | null): { taken: QueueEntry[]; missed: boolean; body: Body } {
    const body: Body = { assignments: [], range_assignments: [] };
    let first = this.queue[0];
    if (first.kind === 'assign' && !unmoved(first, spans)) {
      // Its lines were split or merged: send it by position, a line at a time.
      const { span_ids: _ids, ...voice } = first.assignment;
      const { made } = first;
      this.queue.splice(0, 1, ...first.lines.map(({ id, painted }): QueueEntry => (
        { kind: 'range', made, range: { ...wholeLine(id, []), ...voice }, painted }
      )));
      first = this.queue[0];
    }
    if (first.kind === 'range') {
      this.queue.shift();
      const range = spans && first.painted ? matchRange(first.range, first.painted, spans) : first.range;
      if (range) body.range_assignments.push(range);
      return { taken: [first], missed: !range, body };
    }
    if (first.kind === 'cue' && spans && first.parts.length > 0) {
      const piece = firstPiece(first.parts[0], spans);
      if (!piece) {
        this.queue.shift();
        return { taken: [first], missed: true, body };
      }
      const voice = {
        character_id: piece.span.character_id,
        speaker_profile_name: piece.span.speaker_profile_name,
        performance_data: first.data,
      };
      if (piece.whole) body.assignments.push({ span_ids: [piece.span.id], ...voice });
      else body.range_assignments.push({ ...piece.range, ...voice });
      const taken = [{ ...first, parts: [...first.parts] }];
      first.parts.splice(0, 1, ...(piece.rest ? [piece.rest] : []));
      if (first.parts.length === 0) this.queue.shift();
      return { taken, missed: false, body };
    }
    const taken: QueueEntry[] = [];
    while (this.queue.length > 0) {
      const entry = this.queue[0];
      if (entry.kind === 'assign' && unmoved(entry, spans)) body.assignments.push(entry.assignment);
      else if (entry.kind === 'cue' && !spans && entry.asMade.assignments.length > 0) body.assignments.push(...entry.asMade.assignments);
      else break;
      taken.push(entry);
      this.queue.shift();
    }
    // A cue on words, or one with no lines to find, goes as it was made.
    if (taken.length === 0 && first.kind === 'cue') {
      this.queue.shift();
      return { taken: [first], missed: false, body: first.asMade };
    }
    return { taken, missed: false, body };
  }

  private async drain(): Promise<ScriptViewResponse | undefined> {
    let latest: ScriptViewResponse | undefined;
    // The newest lines known to this run; null until a response or reload.
    let spans: ScriptSpan[] | null = null;
    const lost: LostPaint[] = [];
    let conflicted = false;
    const fail = () => {
      this.stale = true;
      this.madeAtFailure = this.made;
    };
    while (this.queue.length > 0 || this.stale) {
      const chapterId = this.chapterId;
      if (this.stale) {
        spans = await this.callbacks.reload();
        if (chapterId !== this.chapterId) return;
        // Nothing waiting can be sent against lines we cannot read, and after
        // a conflict it would paint over the other change.
        if ((!spans || conflicted) && (this.queue.length > 0 || conflicted)) {
          lost.push(...this.queue.flatMap(lostOf));
          this.queue = [];
          this.callbacks.onError(null, lost);
        }
        if (!spans) break;
        conflicted = false;
        this.stale = false;
        continue;
      }
      const { taken, missed, body } = this.takeBatch(spans);
      if (missed) {
        fail();
        lost.push(...taken.flatMap(lostOf));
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
        this.callbacks.onFlushSuccess(result, this.queue.length === 0, taken.some((e) => e.made > this.madeAtFailure));
      } catch (error) {
        if (chapterId !== this.chapterId) return;
        fail();
        // The rest of a paint sent in pieces goes with the piece that failed.
        this.queue = this.queue.filter((e) => !taken.some((t) => t.made === e.made));
        // A newer revision names the server's one; any other 409 is a refusal
        // with its own message.
        const refused = error as { status?: number; message?: string; base_revision_id?: string } | null;
        if (refused?.status === 409 && refused.base_revision_id !== undefined) {
          conflicted = true;
          lost.push(...taken.flatMap(lostOf));
          this.callbacks.onConflict();
        } else {
          if (!(refused?.status === 409 && refused.message)) lost.push(...taken.flatMap(lostOf));
          this.callbacks.onError(error, lost);
        }
      }
    }
    return latest;
  }
}
