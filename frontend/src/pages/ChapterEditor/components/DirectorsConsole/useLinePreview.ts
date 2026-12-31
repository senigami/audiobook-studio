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
const AUDIO_MISSING = "This line's audio file is missing. Play renders it again.";
// How long a job may take to show in the live list before it is asked for again.
const LISTING_GRACE_MS = 15_000;

interface Submitted {
  text: string;
  request: Promise<string | undefined>;
  jobId?: string;
  at: number;
}

// Names one render of one line, so a new render clears the mark.
const audioKey = (span: ScriptSpan) => `${span.id}|${span.audio_file_path}|${span.audio_generated_at}`;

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
  const submittedRef = useRef(new Map<string, Submitted>());
  // Every job the live list has shown, to tell one that left from one not there yet.
  const listedRef = useRef(new Set<string>());
  useEffect(() => {
    for (const id of Object.keys(jobs)) listedRef.current.add(id);
  }, [jobs]);
  // Renders whose file turned out to be gone, though the server still lists it.
  const missingRef = useRef(new Set<string>());
  const isMissing = useCallback((span: ScriptSpan) => missingRef.current.has(audioKey(span)), []);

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
    // One line on its own is named by its place, not as the whole chapter.
    const lineTitle = current.wanted.length === 1
      ? `Line ${spoken.findIndex((span) => span.id === current.wanted[0]) + 1}` : undefined;
    const clips: { url: string; path: string; start: number; end: number }[] = [];
    for (const id of current.wanted) {
      const file = files.find((item) => item.ids.includes(id));
      if (!file) continue;
      const share = lineShare(file, spoken, id);
      // A re-render can reuse the file name, so the URL carries its render time.
      const first = spoken.find((span) => span.id === file.ids[0]);
      const url = `${file.url}&v=${first?.audio_generated_at ?? ''}`;
      const previous = clips[clips.length - 1];
      if (previous?.url === url && Math.abs(previous.end - share.start) < 1e-9) previous.end = share.end;
      else clips.push({ url, path: first?.audio_file_path ?? '', ...share });
    }
    const fail = async (clip?: (typeof clips)[number]) => {
      unwatchRef.current();
      let message = PLAY_FAILED;
      // The player does not say why, so ask for the file itself.
      const answer = clip && await fetch(clip.url, { headers: { Range: 'bytes=0-0' } }).catch(() => null);
      if (current.token !== tokenRef.current) return;
      if (answer?.status === 404) {
        for (const span of spoken) if (span.audio_file_path === clip!.path) missingRef.current.add(audioKey(span));
        message = AUDIO_MISSING;
        await latestRef.current.reload();
      } else if (answer && !answer.ok) {
        // The server's own reason, when it gives one.
        const reason = await answer.json().then((body) => body?.message, () => null);
        if (typeof reason === 'string' && reason) message = reason;
      }
      if (current.token !== tokenRef.current) return;
      update({ ...current, phase: 'error', message });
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
      loadAndPlay({ scope: 'segment', title: lineTitle ?? latestRef.current.title, audioUrl: clip.url, onEnded: next, onError: () => void fail(clip) });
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
    if (clips.length === 0) void fail();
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
      const missing = wanted.filter((span) => !isCurrent(span) || isMissing(span));
      if (missing.length === 0) { startPlayback(script, next); return; }

      const requests: Promise<string | undefined>[] = [];
      const unsubmitted = missing.filter((span) => {
        const earlier = submittedRef.current.get(span.id);
        if (earlier?.text !== span.text) return true;
        const { jobId, at } = earlier;
        // No job id yet: the request itself is still on its way.
        const status = jobId ? latestRef.current.jobs[jobId]?.status : undefined;
        const running = !jobId || (status ? ACTIVE_STATUSES.has(status)
          : !listedRef.current.has(jobId) && Date.now() - at < LISTING_GRACE_MS);
        if (running) requests.push(earlier.request);
        return !running;
      });
      update({ ...next, phase: 'rendering' });
      if (unsubmitted.length > 0) {
        // Recorded before the answer, so a press in between asks for nothing.
        const request: Promise<string | undefined> = api.generateSegments(unsubmitted.map((span) => span.id))
          .then((result) => result?.job_id);
        const entries = unsubmitted.map((span) => [span.id, { text: span.text, request, at: Date.now() } as Submitted] as const);
        for (const [id, entry] of entries) submittedRef.current.set(id, entry);
        const forget = () => {
          for (const [id, entry] of entries) if (submittedRef.current.get(id) === entry) submittedRef.current.delete(id);
        };
        void request.then((jobId) => {
          if (!jobId) { forget(); return; }
          for (const [, entry] of entries) Object.assign(entry, { jobId, at: Date.now() });
        }, forget);
        requests.push(request);
      }
      const jobIds = new Set((await Promise.all(requests)).filter((id): id is string => Boolean(id)));
      if (token !== tokenRef.current) return;
      update({ ...next, phase: 'rendering', jobIds: [...jobIds] });
    } catch (error) {
      console.error('Failed to preview a line', error);
      if (token === tokenRef.current) {
        update({ ...base, phase: 'error', message: error instanceof Error && error.message ? error.message : RENDER_FAILED });
      }
    }
  }, [chapterId, isMissing, startPlayback, stop, update]);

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
        // Gone from the list counts as over: no final status is coming.
        return status === undefined ? listedRef.current.has(id) : !ACTIVE_STATUSES.has(status);
      });
      const script = await latestRef.current.reload();
      const current = sessionRef.current;
      if (!script || current?.token !== waitingToken || current.phase !== 'rendering') return;
      const ready = current.wanted.every((id) => script.spans.some((span) => span.id === id && isCurrent(span) && !isMissing(span)));
      if (ready) startPlayback(script, current);
      else if (finished) update({ ...current, phase: 'error', message: RENDER_FAILED });
    };
    void check();
  }, [waitingToken, jobStatuses, segmentTick, isMissing, startPlayback, update]);

  const stateOf = useCallback((id: string): LinePreviewState => {
    if (!session?.ids.includes(id)) return 'idle';
    if (session.phase === 'rendering' || session.phase === 'error') return session.phase;
    if (session.phase === 'playing' && playerBus.requestId === session.requestId && playerBus.playing) return 'playing';
    return 'idle';
  }, [session, playerBus.requestId, playerBus.playing]);

  return { stateOf, play, stop, stopLine, isMissing, errorMessage: session?.phase === 'error' ? session.message : undefined };
}
