import { api } from '@/api';
import type { ScriptAssignment, ScriptRangeAssignment, ScriptSpan, ScriptViewResponse } from '@/types';
import { cueData, isStageDirection, spanCue } from '@/pages/ChapterEditor/castBrush';
import type { RemovedCue } from './cueUndo';
import { firstPiece, locate, paintedAt, wholeLine, type PaintedAt } from './rangeByPosition';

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
 * A paint keeps the lines the person saw, and is matched by position and words
 * to the newest lines known here: a click can land after a save returned and
 * before the page is redrawn.
 *
 * A write that fails is never sent again: the chapter is read back, and what
 * still waits is matched to those lines. After a revision conflict nothing
 * waiting is sent at all, so another tab's change is not painted over.
 *
 * A cue change and "not a stage direction" change only that: once lines may
 * have changed, they are worked out from each current line under their words.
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
  /** Everything the last failure message named has now been saved. */
  onResaved?: () => void;
  /** Show the chapter as the server has it; resolves to its lines, or null if unreadable. */
  reload: () => Promise<ScriptSpan[] | null>;
}

/** A paint that was not saved: its words, and whether it was a cue change. */
export interface LostPaint {
  words: string;
  cue: 'add' | 'remove' | false;
}

type Body = { assignments: ScriptAssignment[]; range_assignments: ScriptRangeAssignment[] };

/** Told which cues the saved part of a change took away. */
type OnSaved = (removed: RemovedCue[]) => void;

/** `made` counts paints in the order the person made them. */
type QueueEntry = { made: number; onLost?: () => void; onSaved?: OnSaved } & (
  | { kind: 'assign'; assignment: ScriptAssignment; lines: { id: string; painted: PaintedAt | null }[] }
  | { kind: 'range'; range: ScriptRangeAssignment; painted: PaintedAt | null }
  /**
   * A change worked out line by line. `asMade` is what the person saw,
   * `parts` the words still to be sent by position, and `change` what to write
   * on a current line (null leaves it alone).
   */
  | { kind: 'byLine'; cue: LostPaint['cue']; asMade: Body; parts: PaintedAt[]; change: LineChange }
);

type LineChange = (span: ScriptSpan, at: { start: number; end: number }, spans: ScriptSpan[]) => Omit<ScriptAssignment, 'span_ids'> | null;

/**
 * A cue change touches only the cue: the line keeps its voice and everything
 * else it now holds. A line that has become a stage direction since is left
 * alone; one that already was turns back into speech when a cue is added.
 */
function cueChange(data: ScriptAssignment['performance_data'], spans: ScriptSpan[]): LineChange {
  const annotation = data?.performance ?? null;
  const directions = spans.filter(isStageDirection)
    .flatMap((span) => paintedAt(wholeLine(span.id, spans), spans) ?? []);
  return (span, at, current) => {
    const wasDirection = directions.some((d) => {
      const now = locate(d, current);
      return Boolean(now && now.start <= at.start && at.end <= now.end);
    });
    if (isStageDirection(span) && !(annotation && wasDirection)) return null;
    return {
      character_id: span.character_id,
      speaker_profile_name: span.speaker_profile_name,
      performance_data: cueData(span, annotation),
    };
  };
}

/** A voice over a stage direction: it removes the mark, and nothing from other lines. */
function speechAgain({ character_id, speaker_profile_name }: Omit<ScriptAssignment, 'span_ids'>): LineChange {
  return (span) => ({
    character_id,
    speaker_profile_name,
    ...(isStageDirection(span) ? { performance_data: null } : {}),
  });
}

function paintedOf(entry: QueueEntry): PaintedAt[] {
  const painted = entry.kind === 'range' ? [entry.painted]
    : entry.kind === 'byLine' ? entry.parts
      : entry.lines.map((line) => line.painted);
  return painted.flatMap((p) => p ?? []);
}

function lostOf(entry: QueueEntry): LostPaint[] {
  const cue = entry.kind === 'byLine' ? entry.cue : false;
  return paintedOf(entry).map((p) => ({ words: p.text, cue }));
}

/** The words a request wrote, by their position in `spans`. */
function writtenBy({ assignments, range_assignments }: Body, spans: ScriptSpan[]): PaintedAt[] {
  const ranges = [...assignments.flatMap((a) => a.span_ids.map((id) => wholeLine(id, spans))), ...range_assignments];
  return ranges.flatMap((range) => paintedAt(range, spans) ?? []);
}

function covers(written: PaintedAt, lost: PaintedAt): boolean {
  return written.start <= lost.start && lost.end <= written.end
    && Array.from(written.words).slice(lost.start - written.start, lost.end - written.start).join('') === lost.words;
}

/** True when every line of a whole-line paint is still the line the person painted. */
function unmoved(entry: Extract<QueueEntry, { kind: 'assign' }>, spans: ScriptSpan[] | null): boolean {
  return !spans || entry.lines.every(({ id, painted }) => {
    if (!painted) return true;
    const found = locate(painted, spans);
    return found?.range.start_span_id === id && found.startText === painted.startText;
  });
}

/** Held drags flush on this cadence; discrete clicks flush at once. */
const DEFAULT_FLUSH_INTERVAL_MS = 120;

export class MutationCollector {
  private queue: QueueEntry[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private draining: Promise<ScriptViewResponse | undefined> | null = null;
  /** A save failed, so what is on screen may not be what the server has. */
  private stale = false;
  /** The newest lines: from a save, a read-back or a redraw, whichever came last. */
  private known: ScriptSpan[] | null = null;
  /** Everything lost since a paint made after the last failure saved. */
  private lost: LostPaint[] = [];
  /** The words the latest failure message names that have not saved since. */
  private unsaved: PaintedAt[] = [];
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

  /** The page now shows these lines. */
  see(spans: ScriptSpan[]): void {
    this.known = spans;
  }

  /**
   * `spans` are the lines the person painted on, so the words can be found
   * again if lines move. `cueOnly` leaves every voice as it is. `onLost` is
   * called if the paint cannot be saved.
   */
  enqueueAssign(assignment: ScriptAssignment, spans: ScriptSpan[] = [], cueOnly = false, onLost?: () => void, onSaved?: OnSaved): void {
    if (cueOnly) {
      this.enqueueCue([assignment], spans, onLost, onSaved);
      return;
    }
    const lines = assignment.span_ids.map((id) => ({ id, painted: paintedAt(wholeLine(id, spans), spans) }));
    const byLine = this.byLine(assignment, spans, false);
    this.enqueue(byLine
      ? {
        ...byLine, made: ++this.made, onLost, onSaved, asMade: { assignments: [assignment], range_assignments: [] },
        parts: lines.flatMap(({ painted }) => painted ?? []),
      }
      : { kind: 'assign', made: ++this.made, onLost, onSaved, assignment, lines });
  }

  /**
   * One cue added to, or removed from, several lines. It is one change, so no
   * line is written when the words of another are already gone.
   */
  enqueueCue(assignments: ScriptAssignment[], spans: ScriptSpan[], onLost?: () => void, onSaved?: OnSaved): void {
    this.enqueue({
      ...this.byLine(assignments[0], spans, true)!, made: ++this.made, onLost, onSaved,
      asMade: { assignments, range_assignments: [] },
      parts: assignments.flatMap((a) => a.span_ids).flatMap((id) => paintedAt(wholeLine(id, spans), spans) ?? []),
    });
  }

  enqueueRangeAssign(range: ScriptRangeAssignment, spans: ScriptSpan[] = [], cueOnly = false, onLost?: () => void, onSaved?: OnSaved): void {
    const painted = paintedAt(range, spans);
    const byLine = this.byLine(range, spans, cueOnly);
    this.enqueue(byLine
      ? {
        ...byLine, made: ++this.made, onLost, onSaved, asMade: { assignments: [], range_assignments: [range] },
        parts: painted ? [painted] : [],
      }
      : { kind: 'range', made: ++this.made, onLost, onSaved, range, painted });
  }

  private byLine(made: Omit<ScriptAssignment, 'span_ids'>, spans: ScriptSpan[], cueOnly: boolean) {
    if (cueOnly) {
      const cue = made.performance_data?.performance ? 'add' as const : 'remove' as const;
      return { kind: 'byLine' as const, cue, change: cueChange(made.performance_data, spans) };
    }
    if (made.performance_data !== null) return null;
    return { kind: 'byLine' as const, cue: false as const, change: speechAgain(made) };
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
    this.known = null;
    this.lost = [];
    this.unsaved = [];
  }

  private scheduleFlush(): void {
    if (this.flushTimer || this.draining) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, this.flushIntervalMs);
  }

  /**
   * The next request, matched to the newest lines (null before any are
   * known). `missed` is a paint whose words are gone.
   */
  private takeBatch(spans: ScriptSpan[] | null): { taken: QueueEntry[]; missed: boolean; body: Body; removed?: RemovedCue[] } {
    const body: Body = { assignments: [], range_assignments: [] };
    let first = this.queue[0];
    if (first.kind === 'assign' && !unmoved(first, spans)) {
      // Its lines were split or merged: send it by position, a line at a time.
      const { span_ids: _ids, ...voice } = first.assignment;
      const { made, onLost, onSaved } = first;
      this.queue.splice(0, 1, ...first.lines.map(({ id, painted }): QueueEntry => (
        { kind: 'range', made, onLost, onSaved, range: { ...wholeLine(id, []), ...voice }, painted }
      )));
      first = this.queue[0];
    }
    if (first.kind === 'range') {
      this.queue.shift();
      let range: ScriptRangeAssignment | null = first.range;
      if (spans && first.painted) {
        const found = locate(first.painted, spans);
        range = found && { ...first.range, ...found.range };
      }
      if (range) body.range_assignments.push(range);
      return { taken: [first], missed: !range, body };
    }
    if (first.kind === 'byLine' && spans && first.parts.length > 0) return this.takeLine(first, spans);
    const taken: QueueEntry[] = [];
    while (this.queue.length > 0) {
      const entry = this.queue[0];
      if (entry.kind === 'assign' && unmoved(entry, spans)) body.assignments.push(entry.assignment);
      else if (entry.kind === 'byLine' && !spans && entry.asMade.assignments.length > 0) body.assignments.push(...entry.asMade.assignments);
      else break;
      taken.push(entry);
      this.queue.shift();
    }
    // A change on words, or one with no lines to find, goes as it was made.
    if (taken.length === 0 && first.kind === 'byLine') {
      this.queue.shift();
      return { taken: [first], missed: false, body: first.asMade };
    }
    return { taken, missed: false, body };
  }

  /** One current line's worth of a by-line change; an empty body when none is left to change. */
  private takeLine(entry: Extract<QueueEntry, { kind: 'byLine' }>, spans: ScriptSpan[]) {
    const taken: QueueEntry[] = [{ ...entry, parts: [...entry.parts] }];
    const body: Body = { assignments: [], range_assignments: [] };
    const removed: RemovedCue[] = [];
    if (!entry.parts.every((part) => firstPiece(part, spans))) {
      this.queue.shift();
      return { taken, missed: true, body };
    }
    while (entry.parts.length > 0 && body.assignments.length + body.range_assignments.length === 0) {
      const piece = firstPiece(entry.parts[0], spans)!;
      entry.parts.splice(0, 1, ...(piece.rest ? [piece.rest] : []));
      const change = entry.change(piece.span, piece.at, spans);
      if (!change) continue;
      const { id, performance_data: data } = piece.span;
      if (entry.cue === 'remove' && data && spanCue(piece.span)) removed.push({ id, data, painted: paintedAt(piece.range, spans)! });
      if (piece.whole) body.assignments.push({ span_ids: [piece.span.id], ...change });
      else body.range_assignments.push({ ...piece.range, ...change });
    }
    if (entry.parts.length === 0) this.queue.shift();
    return { taken, missed: false, body, removed };
  }

  private async drain(): Promise<ScriptViewResponse | undefined> {
    let latest: ScriptViewResponse | undefined;
    let conflicted = false;
    const lose = (entries: QueueEntry[]) => {
      entries.forEach((entry) => entry.onLost?.());
      if (this.lost.length === 0) this.unsaved = [];
      this.unsaved.push(...entries.flatMap(paintedOf));
      this.lost.push(...entries.flatMap(lostOf));
    };
    const fail = () => {
      this.stale = true;
      this.madeAtFailure = this.made;
    };
    while (this.queue.length > 0 || this.stale) {
      const chapterId = this.chapterId;
      if (this.stale) {
        const read = await this.callbacks.reload();
        if (chapterId !== this.chapterId) return;
        if (read) this.known = read;
        // Older than what was just read; showing it again would undo the read.
        latest = undefined;
        // Nothing waiting can be sent against lines we cannot read, and after
        // a conflict it would paint over the other change.
        if ((!read || conflicted) && (this.queue.length > 0 || conflicted)) {
          lose(this.queue);
          this.queue = [];
          // Only a page that was read back shows the newest version.
          if (conflicted && read) this.callbacks.onConflict();
          this.callbacks.onError(null, this.lost);
        }
        if (!read) break;
        conflicted = false;
        this.stale = false;
        continue;
      }
      const { taken, missed, body, removed = [] } = this.takeBatch(this.known);
      if (missed) {
        fail();
        lose(taken);
        this.callbacks.onError(null, this.lost);
        continue;
      }
      if (body.assignments.length + body.range_assignments.length === 0) {
        // Every line left was skipped: show the server's lines, not the preview.
        if (this.queue.length === 0) {
          if (latest) this.callbacks.onFlushSuccess(latest, true, false);
          else this.stale = true;
        }
        continue;
      }
      try {
        const result = await api.saveScriptAssignments(chapterId, {
          base_revision_id: this.callbacks.getRevisionId(),
          ...body,
        });
        if (chapterId !== this.chapterId) return;
        latest = result;
        const written = this.known ? writtenBy(body, this.known) : [];
        this.known = result.spans;
        this.callbacks.adoptRevision(result.base_revision_id);
        // Found again in the reply, where a word change has split its line.
        const gone = removed.flatMap((cue) => {
          const painted = locate(cue.painted, result.spans);
          return painted ? [{ ...cue, painted }] : [];
        });
        taken.forEach((entry) => entry.onSaved?.(gone));
        const afterFailure = taken.some((e) => e.made > this.madeAtFailure);
        if (afterFailure) this.lost = [];
        this.callbacks.onFlushSuccess(result, this.queue.length === 0, afterFailure);
        const still = this.unsaved.filter((lost) => !written.some((w) => covers(w, lost)));
        if (this.unsaved.length > 0 && still.length === 0) this.callbacks.onResaved?.();
        this.unsaved = still;
      } catch (error) {
        if (chapterId !== this.chapterId) return;
        fail();
        // The rest of a paint sent in pieces goes with the piece that failed,
        // and is named with it. A by-line change already counts its own rest.
        const sameGesture = (e: QueueEntry) => taken.some((t) => t.made === e.made);
        const dropped = this.queue.filter(sameGesture);
        this.queue = this.queue.filter((e) => !sameGesture(e));
        const unsaved = [...taken, ...dropped.filter((e) => e.kind !== 'byLine')];
        // A newer revision names the server's one; any other 409 is a refusal
        // with its own message.
        const refused = error as { status?: number; message?: string; base_revision_id?: string } | null;
        if (refused?.status === 409 && refused.base_revision_id !== undefined) {
          // Reported once the chapter has been read back.
          conflicted = true;
          lose(unsaved);
        } else {
          if (refused?.status === 409 && refused.message) unsaved.forEach((e) => e.onLost?.());
          else lose(unsaved);
          this.callbacks.onError(error, this.lost);
        }
      }
    }
    return latest;
  }
}
