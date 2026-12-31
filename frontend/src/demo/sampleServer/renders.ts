/** Plays a render the way the backend reports one: queue rows, then socket frames. */

import {
  chapterLifecycle, chapterProgress, jobLifecycle, jobsSnapshot, queueItemStatus, segmentProgress, segmentsLifecycle,
} from '../scenes/frameBuilders';
import { clipOf, soundOf } from './clips';
import { chapterOf, patchChapter, patchLine, segmentsOf, type Store } from './store';

export const STEP_MS = 700;
const ACTIVE = ['queued', 'preparing', 'running', 'finalizing'];

export const queueRows = (store: Store): any[] => store.answers['/api/processing_queue'];
export const isActive = (row: any): boolean => ACTIVE.includes(row.status);

const jobOf = (row: any) => ({
  id: row.id, project_id: row.project_id, chapter_id: row.chapter_id, engine: 'xtts', kind: row.kind,
  chapter_file: '', status: row.status, progress: row.progress ?? 0, created_at: row.created_at,
  started_at: row.started_at, completed_at: row.completed_at, safe_mode: true, make_mp3: false,
  warning_count: 0, custom_title: row.custom_title ?? row.chapter_title,
  error: row.error ?? null, segment_ids: row.segment_ids,
});

export const snapshot = (store: Store) => jobsSnapshot(queueRows(store).map(jobOf));

export const queueChanged = () => ({
  type: 'studio_event', version: 1, topic: 'queue.items', eventKind: 'queue_item_invalidated',
  ids: {}, payload: { reasonCode: 'QUEUE_INVALIDATED', changedFields: [] },
});

export const addAudiobook = (store: Store, row: any) => {
  const filename = `${row.project_name} (new).m4b`;
  store.answers[`/api/projects/${row.project_id}/audiobooks`].unshift({
    filename, download_filename: filename, title: filename, url: `/projects/${row.project_id}/m4b/${filename}`,
    cover_url: null, created_at: Date.now() / 1000, size_bytes: 48_000_000,
  });
};

/** How long the chapter's recorded lines last, end to end. */
const lengthOf = (lines: any[]): number =>
  Math.round(lines.reduce((sum, line) => sum + (clipOf(line)?.seconds ?? 0), 0) * 10) / 10;

export const createRenderer = (store: () => Store, emit: (frame: unknown) => void) => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let held = false;
  let stepMs = STEP_MS;
  let stepEnds = 0;
  /** What was left of the step a hold cut short. */
  let left: number | null = null;

  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    left = null;
  };

  const publish = (row: any, message: string | null = null) => {
    const ids = { jobId: row.id, projectId: row.project_id, chapterId: row.chapter_id };
    emit(queueItemStatus({
      ...ids, status: row.status, progress: row.progress ?? 0, etaSeconds: row.eta ?? null,
      customTitle: row.chapter_title, engine: 'xtts', kind: row.kind, message,
      startedAt: row.started_at, completedAt: row.completed_at,
    }));
    emit(chapterProgress({ ...ids, status: row.status, progress: row.progress ?? 0, etaSeconds: row.eta ?? null }));
  };

  const finish = (row: any, status: 'done' | 'cancelled') => {
    row.status = status;
    row.completed_at = Date.now() / 1000;
    const done = status === 'done';
    if (row.voice && done) {
      const profile = store().answers['/api/speaker-profiles'].find((item: any) => item.name === row.voice);
      if (profile) profile.preview_url = `/out/voices/${row.voice}/sample.mp3`;
    }
    // A render of chosen lines leaves the chapter's own status alone.
    if (row.chapter_id && !row.segment_ids) patchChapter(store(), row.chapter_id, done
      ? {
        audio_status: 'done', audio_file_path: 'chapter.wav', has_wav: true, audio_length_seconds: lengthOf(segmentsOf(store(), row.chapter_id)),
        audio_generated_at: row.completed_at, done_segments_count: segmentsOf(store(), row.chapter_id).length,
      }
      : { audio_status: 'unprocessed' });
    row.chapter_audio_status = chapterOf(store(), row.chapter_id)?.audio_status;
    publish(row);
    const ids = { jobId: row.id, projectId: row.project_id, chapterId: row.chapter_id };
    emit(jobLifecycle({ ...ids, status, updatedAt: row.completed_at }));
    emit(segmentsLifecycle(ids));
    // The server says a chapter changed when its job ends; the book reloads on this.
    if (row.chapter_id) emit(chapterLifecycle(ids));
    emit(queueChanged());
  };

  /** One step of the job under way, else of the first in the queue; others wait, as with one engine. */
  const step = () => {
    timer = null;
    const active = queueRows(store()).filter(isActive);
    const row = active.find(item => item.status !== 'queued') ?? active[0];
    if (!row || store().paused) return;
    const all = row.chapter_id ? segmentsOf(store(), row.chapter_id) : [];
    const lines = row.segment_ids ? all.filter(line => row.segment_ids.includes(line.id)) : all;
    const ids = { jobId: row.id, projectId: row.project_id, chapterId: row.chapter_id };
    if (row.status === 'queued') {
      row.status = 'preparing';
      row.started_at = Date.now() / 1000;
      publish(row, 'Preparing the voice');
      emit(queueChanged());
    } else {
      row.status = 'running';
      const made: number = row.made ?? 0;
      const line = lines[made];
      if (!line) {
        finish(row, 'done');
      } else {
        // The script reads the file name too: without it a rendered line has nothing to play.
        patchLine(store(), row.chapter_id, line.id, {
          audio_status: 'done', audio_file_path: soundOf(line), audio_generated_at: Date.now() / 1000,
        });
        row.made = made + 1;
        row.progress = Math.round((row.made / lines.length) * 100) / 100;
        row.eta = Math.ceil((lines.length - row.made) * (stepMs / 1000));
        emit(segmentProgress({
          ...ids, segmentId: line.id, status: 'done', progress: 1, reasonCode: 'SEGMENT_SAVED',
          segmentIndex: made, segmentCount: lines.length,
        }));
        publish(row);
        emit(segmentsLifecycle(ids));
      }
    }
    start();
  };

  const start = () => {
    if (timer || held || store().paused) return;
    if (!queueRows(store()).some(isActive)) {
      left = null;
      return;
    }
    const wait = left ?? stepMs;
    left = null;
    stepEnds = Date.now() + wait;
    timer = setTimeout(step, wait);
  };

  /** Freezes renders with the scene, so the next step still finds what it points at. */
  const hold = (next: boolean) => {
    if (next === held) return;
    held = next;
    if (!held) return start();
    const rest = timer ? Math.max(0, stepEnds - Date.now()) : left;
    stop();
    left = rest;
  };

  /** For a scene that has to act while a render is still going. */
  const setPace = (ms: number) => { stepMs = ms; };

  return { start, stop, hold, setPace, finish, publish };
};

export type Renderer = ReturnType<typeof createRenderer>;
