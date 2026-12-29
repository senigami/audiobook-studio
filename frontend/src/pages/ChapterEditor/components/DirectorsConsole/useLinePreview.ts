import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '@/api';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import { getSnapshot, loadAndPlay, pause, seek, subscribe, usePlayerBus } from '@/store/playerBus';
import { ACTIVE_STATUSES } from '@/utils/jobStatus';
import { isSpokenLine } from '@/pages/ChapterEditor/audiobookRendering';
import type { ScriptSpan, ScriptViewResponse } from '@/types';
import { lineAudioFiles, lineShare } from './lineAudio';

export type LinePreviewState = 'idle' | 'rendering' | 'playing' | 'error';

interface Session {
  token: number;
  ids: string[];
  /** 'checking' reads the script to decide between playing and rendering. */
  phase: 'checking' | 'rendering' | 'playing' | 'error';
  jobIds: string[];
  wanted: string[];
  requestId?: number;
  message?: string;
}

interface UseLinePreviewArgs {
  bookId: string;
  chapterId: string | null;
  /** The script as the server has it now; null when it could not be read. */
  reload: () => Promise<ScriptViewResponse | null>;
}

const isCurrent = (span: ScriptSpan) => span.status === 'rendered' && Boolean(span.audio_file_path);
const RENDER_FAILED = "Couldn't render this line. Try again.";
const PLAY_FAILED = "Couldn't play this line. Try again.";

/**
 * The one place that decides whether a Play press plays or renders first.
 * Lines with current audio play at once; the others render in one request and
 * play when the live job and segment updates say their audio has landed.
 */
export function useLinePreview({ bookId, chapterId, reload }: UseLinePreviewArgs) {
  const { jobs, segmentUpdate, chapters } = useBookDataContext();
  const playerBus = usePlayerBus();
  const [session, setSession] = useState<Session | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const tokenRef = useRef(0);
  const mountedRef = useRef(true);
  const unwatchRef = useRef<() => void>(() => undefined);
  // Renders already asked for, so a second press never asks for the same line twice.
  const submittedRef = useRef(new Map<string, { jobId: string; text: string }>());

  const title = chapters.find((chapter) => chapter.id === chapterId)?.title || 'Chapter';
  // The latest values, for work that finishes after a later render.
  const latestRef = useRef({ reload, jobs, title });
  useLayoutEffect(() => {
    latestRef.current = { reload, jobs, title };
  });

  const update = useCallback((next: Session | null) => {
    sessionRef.current = next;
    setSession(next);
  }, []);

  const stop = useCallback(() => {
    tokenRef.current += 1;
    unwatchRef.current();
    const requestId = sessionRef.current?.requestId;
    const snapshot = getSnapshot();
    if (requestId !== undefined && snapshot.requestId === requestId && snapshot.playing) pause();
    update(null);
  }, [update]);

  /** Stops only if this line is the one rendering or playing. */
  const stopLine = useCallback((id: string) => {
    if (sessionRef.current?.ids.includes(id)) stop();
  }, [stop]);

  // Leaving the mode or the chapter must never start audio on another screen.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stop();
    };
  }, [chapterId, stop]);

  const startPlayback = useCallback((script: ScriptViewResponse, current: Session) => {
    const spoken = script.spans.filter(isSpokenLine);
    const files = lineAudioFiles(spoken, bookId, chapterId!);
    const clips: { url: string; start: number; end: number }[] = [];
    for (const id of current.wanted) {
      const file = files.find((item) => item.ids.includes(id));
      if (!file) continue;
      const share = lineShare(file, spoken, id);
      // A re-render can reuse the file name, so the URL carries its render time.
      const stamp = spoken.find((span) => span.id === file.ids[0])?.audio_generated_at ?? '';
      const url = `${file.url}&v=${stamp}`;
      const previous = clips[clips.length - 1];
      if (previous?.url === url && Math.abs(previous.end - share.start) < 1e-9) previous.end = share.end;
      else clips.push({ url, ...share });
    }
    const fail = () => {
      unwatchRef.current();
      update({ ...current, phase: 'error', message: PLAY_FAILED });
    };
    const playClip = (index: number) => {
      unwatchRef.current();
      if (current.token !== tokenRef.current) return;
      const clip = clips[index];
      if (!clip) {
        update(null);
        return;
      }
      let finished = false;
      const next = () => {
        if (finished) return;
        finished = true;
        playClip(index + 1);
      };
      loadAndPlay({ scope: 'segment', title: latestRef.current.title, audioUrl: clip.url, onEnded: next, onError: fail });
      const requestId = getSnapshot().requestId;
      update({ ...current, phase: 'playing', requestId });
      let placed = clip.start === 0;
      if (placed && clip.end >= 1) return;
      const unsubscribe = subscribe(() => {
        const snapshot = getSnapshot();
        if (snapshot.requestId !== requestId) { unsubscribe(); return; }
        if (!snapshot.duration) return;
        if (!placed) {
          placed = true;
          seek(clip.start * snapshot.duration);
        } else if (clip.end < 1 && snapshot.position >= clip.end * snapshot.duration) {
          unsubscribe();
          pause();
          next();
        }
      });
      unwatchRef.current = unsubscribe;
    };
    if (clips.length === 0) fail();
    else playClip(0);
  }, [bookId, chapterId, update]);

  const play = useCallback(async (ids: string[]) => {
    if (!mountedRef.current || !chapterId || ids.length === 0) return;
    const active = sessionRef.current;
    if (active && active.ids.some((id) => ids.includes(id))) {
      const snapshot = getSnapshot();
      const busy = active.phase === 'checking' || active.phase === 'rendering'
        || (active.phase === 'playing' && snapshot.requestId === active.requestId && snapshot.playing);
      if (busy) { stop(); return; }
    }
    stop();
    const token = tokenRef.current;
    const base: Session = { token, ids, phase: 'checking', jobIds: [], wanted: [] };
    update(base);
    try {
      const script = await latestRef.current.reload();
      if (token !== tokenRef.current) return;
      if (!script) { update({ ...base, phase: 'error', message: RENDER_FAILED }); return; }
      const wanted = script.spans.filter((span) => ids.includes(span.id) && isSpokenLine(span));
      if (wanted.length === 0) { update(null); return; }
      const next = { ...base, wanted: wanted.map((span) => span.id) };
      const missing = wanted.filter((span) => !isCurrent(span));
      if (missing.length === 0) { startPlayback(script, next); return; }

      const jobIds = new Set<string>();
      const unsubmitted = missing.filter((span) => {
        const earlier = submittedRef.current.get(span.id);
        const stillRunning = earlier?.text === span.text && ACTIVE_STATUSES.has(latestRef.current.jobs[earlier.jobId]?.status ?? '');
        if (stillRunning) jobIds.add(earlier.jobId);
        return !stillRunning;
      });
      update({ ...next, phase: 'rendering' });
      if (unsubmitted.length > 0) {
        const result = await api.generateSegments(unsubmitted.map((span) => span.id));
        if (result?.job_id) {
          jobIds.add(result.job_id);
          for (const span of unsubmitted) submittedRef.current.set(span.id, { jobId: result.job_id, text: span.text });
        }
      }
      if (token !== tokenRef.current) return;
      update({ ...next, phase: 'rendering', jobIds: [...jobIds] });
    } catch (error) {
      console.error('Failed to preview a line', error);
      if (token === tokenRef.current) {
        update({ ...base, phase: 'error', message: error instanceof Error && error.message ? error.message : RENDER_FAILED });
      }
    }
  }, [chapterId, startPlayback, stop, update]);

  const jobStatuses = (session?.jobIds ?? []).map((id) => jobs[id]?.status ?? '').join(',');
  const segmentTick = segmentUpdate?.chapterId === chapterId ? segmentUpdate?.tick : 0;
  const waitingToken = session?.phase === 'rendering' && session.jobIds.length > 0 ? session.token : null;

  // Look at the script again whenever the render reports something.
  useEffect(() => {
    if (waitingToken === null) return;
    const check = async () => {
      // Read before the script: a job seen as finished has already written its lines.
      const finished = sessionRef.current?.jobIds.every((id) => {
        const status = latestRef.current.jobs[id]?.status;
        return status !== undefined && !ACTIVE_STATUSES.has(status);
      });
      const script = await latestRef.current.reload();
      const current = sessionRef.current;
      if (!script || current?.token !== waitingToken || current.phase !== 'rendering') return;
      const ready = current.wanted.every((id) => script.spans.some((span) => span.id === id && isCurrent(span)));
      if (ready) startPlayback(script, current);
      else if (finished) update({ ...current, phase: 'error', message: RENDER_FAILED });
    };
    void check();
  }, [waitingToken, jobStatuses, segmentTick, startPlayback, update]);

  const stateOf = useCallback((id: string): LinePreviewState => {
    if (!session?.ids.includes(id)) return 'idle';
    if (session.phase === 'rendering' || session.phase === 'error') return session.phase;
    if (session.phase === 'playing' && playerBus.requestId === session.requestId && playerBus.playing) return 'playing';
    return 'idle';
  }, [session, playerBus.requestId, playerBus.playing]);

  return { stateOf, play, stop, stopLine, errorMessage: session?.phase === 'error' ? session.message : undefined };
}
