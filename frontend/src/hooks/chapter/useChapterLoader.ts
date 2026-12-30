import { useEffect, useCallback, useRef, useMemo, useState } from 'react';
import { withIdentityColors } from '@/utils/characterColors';
import { api } from '@/api';
import { pickRelevantJob } from '@/utils/jobSelection';
import { shouldEnableStudioDebugLogging, recordStudioDebugSnapshot } from '@/utils/runtimeDebug';
import type { ChapterEditorState } from '@/hooks/chapter/useChapterEditorState';
import type { Job } from '@/types';
import { paintsSaving } from '@/utils/paintsLeftSaving';

const LOAD_RETRY_MS = 2000;

export type ChapterVisit = { visit: number; isCurrent: () => boolean };

/** What a save tells the loader: the title it wrote, and the text with the revision the server gave it. */
export type SavedValues = { title?: string; text?: { content: string; revision: string | null } };

export const useChapterLoader = (
  state: ChapterEditorState,
  chapterId: string,
  projectId: string,
  chapterJobs: Job[],
  segmentUpdate?: { chapterId: string; tick: number },
  chapterUpdate?: { chapterId: string; tick: number }
) => {
  const {
    setChapter, setTitle, setText, setLocalVoice,
    setSegments, setCharacters, setScriptViewData,
    setGeneratingSegmentIds, pendingGenerationIdsRef,
    pendingGenerationTimesRef, segmentRefreshTimerRef,
    completionPollTimerRef, completionPollAttemptsRef, queueSyncTimerRef,
    setLoading, setScriptViewLoading,
    setChapterNotFound, setSaveConflictError,
    segments, title, text
  } = state;

  // COR-F-1: loadChapter used to unconditionally clobber the local title/text
  // draft with whatever the server returned — on mount, on every WS
  // chapter-update tick, AND on every 1s completion-poll iteration. The
  // autosave in useStudioChapter.ts is debounced 1500ms, so a reload landing
  // inside that window would revert an unsaved edit before it had a chance to
  // save. These refs track (a) the current draft values, read without making
  // loadChapter depend on title/text (which would re-trigger it on every
  // keystroke), and (b) the server value last applied by THIS hook, so a
  // reload can tell "user has an unsaved local edit" apart from "server value
  // genuinely changed since we last loaded".
  const currentTitleRef = useRef(title);
  useEffect(() => { currentTitleRef.current = title; }, [title]);
  const currentTextRef = useRef(text);
  useEffect(() => { currentTextRef.current = text; }, [text]);
  const lastLoadedTitleRef = useRef<string | undefined>(undefined);
  const lastLoadedTextRef = useRef<string | undefined>(undefined);
  // The server revision the text draft was edited from. A text save sends it,
  // and the server refuses the save when its text has moved on, so a draft
  // never overwrites text it did not see. Only a load that applies the
  // server's text, or a text save, moves it; a reload that keeps a local edit
  // does not.
  const textBaseRevisionRef = useRef<string | null>(null);

  // The one guard for chapter switching (#356, #366). A visit is one stretch
  // of this editor on one chapter. The Cast tool takes its chapter from the
  // route and the workspace remounts per chapter, so in the app a visit ends
  // when the editor unmounts; a chapterId change in place starts a new visit
  // too. Every function made for a render is bound to that render's visit and,
  // wherever it applies data or writes, checks isCurrent() first, so a
  // function kept from an ended visit changes nothing however it is called.
  const [visitState, setVisitState] = useState({ chapterId, visit: 0 });
  if (visitState.chapterId !== chapterId) {
    setVisitState({ chapterId, visit: visitState.visit + 1 });
    // Same render step as the visit bump, so no committed render pairs the new
    // visit with the previous chapter's data. A null chapter keeps autosave
    // from writing into the new chapter while it loads; empty segments and no
    // script view keep an assignment from sending the old chapter's span ids.
    setChapter(null);
    setTitle('');
    setText('');
    setSegments([]);
    setScriptViewData(null);
    setScriptViewLoading(true);
    setSaveConflictError(null);
    setLoading(true);
  }
  const visit = visitState.visit;
  const currentVisitRef = useRef<number | null>(visit);
  const chapterVisit = useMemo(
    () => ({ visit, isCurrent: () => currentVisitRef.current === visit }),
    [visit],
  );

  // Declared before the load effect, so a new visit starts clean before its
  // first load runs.
  useEffect(() => {
    currentVisitRef.current = visit;
    // Nothing from an earlier visit may be judged an unsaved edit of this one.
    lastLoadedTitleRef.current = undefined;
    lastLoadedTextRef.current = undefined;
    textBaseRevisionRef.current = null;
    return () => {
      currentVisitRef.current = null;
      if (segmentRefreshTimerRef.current) clearTimeout(segmentRefreshTimerRef.current);
      if (queueSyncTimerRef.current) {
        clearTimeout(queueSyncTimerRef.current);
        queueSyncTimerRef.current = null;
      }
    };
  }, [visit, segmentRefreshTimerRef, queueSyncTimerRef]);

  // Bumped on every save; a load that started before a save must not apply
  // its older server values over what was just saved.
  const saveSequenceRef = useRef(0);

  // Called by a save of the current visit right after the server accepted it.
  const markSaved = useCallback((saved: SavedValues) => {
    saveSequenceRef.current += 1;
    if (saved.title !== undefined) lastLoadedTitleRef.current = saved.title;
    if (saved.text) {
      lastLoadedTextRef.current = saved.text.content;
      textBaseRevisionRef.current = saved.text.revision;
    }
  }, []);

  const getTextBaseRevision = useCallback(() => textBaseRevisionRef.current, []);

  const liveSegmentJobIds = useMemo(() => {
    const ids = new Set<string>();
    for (const chapterJob of chapterJobs) {
      if (!['queued', 'waiting_for_resources', 'preparing', 'running', 'finalizing'].includes(chapterJob.status)) continue;
      for (const segmentId of chapterJob.segment_ids || []) {
        ids.add(segmentId);
      }
    }
    return ids;
  }, [chapterJobs]);

  const liveSegmentJobIdsRef = useRef(liveSegmentJobIds);
  useEffect(() => { liveSegmentJobIdsRef.current = liveSegmentJobIds; }, [liveSegmentJobIds]);
  const shouldLogLoadTimings = import.meta.env.DEV || shouldEnableStudioDebugLogging();

  const loadOnce = useCallback(async (source: string): Promise<'done' | 'overtaken' | 'failed'> => {
    const loadStartedAt = performance.now();
    const isStale = () => !chapterVisit.isCurrent();
    const saveSequenceAtStart = saveSequenceRef.current;
    try {
      setScriptViewLoading(true);
      const painting = paintsSaving(chapterId);
      if (painting) {
        await painting;
        if (isStale()) return 'done';
      }
      const chaptersStartedAt = performance.now();
      // Single-chapter fetch, not the whole project's chapter list (with every
      // other chapter's full text_content) — this only needs `chapterId`'s own
      // metadata/text, and this loader re-runs on mount, on every WS
      // chapter-update tick, and on completion-poll ticks.
      const target = await api.fetchChapter(chapterId, projectId);
      if (isStale()) return 'done';
      if (saveSequenceRef.current !== saveSequenceAtStart) return 'overtaken';
      setChapterNotFound(false);
      if (shouldLogLoadTimings) {
        recordStudioDebugSnapshot('load:chapter metadata', {
          chapterId,
          projectId,
          source,
          ms: Math.round(performance.now() - chaptersStartedAt),
        });
      }
      if (target) {
        setChapter(target);
        // Only apply the server's title/text when there is no pending local
        // edit relative to the last value THIS hook loaded — `undefined`
        // (nothing loaded yet, e.g. the very first mount) always applies.
        const previousLoadedTitle = lastLoadedTitleRef.current;
        const previousLoadedText = lastLoadedTextRef.current;
        const hasUnsavedTitleEdit = previousLoadedTitle !== undefined && currentTitleRef.current !== previousLoadedTitle;
        const hasUnsavedTextEdit = previousLoadedText !== undefined && currentTextRef.current !== previousLoadedText;
        if (!hasUnsavedTitleEdit) setTitle(target.title);
        if (!hasUnsavedTextEdit) {
          setText(target.text_content || '');
          textBaseRevisionRef.current = target.text_revision ?? null;
        }
        lastLoadedTitleRef.current = target.title;
        lastLoadedTextRef.current = target.text_content || '';
        setLocalVoice(target.speaker_profile_name || '');
      }
      const detailsStartedAt = performance.now();
      const [segs, chars, scriptView] = await Promise.all([
        api.fetchSegments(chapterId),
        api.fetchCharacters(projectId, chapterId),
        api.fetchScriptView(chapterId).catch(() => null)
      ]);
      if (isStale()) return 'done';
      if (shouldLogLoadTimings) {
        recordStudioDebugSnapshot('load:chapter details', {
          chapterId,
          projectId,
          source,
          ms: Math.round(performance.now() - detailsStartedAt),
          segments: segs.length,
          hasScriptView: !!scriptView,
        });
      }
      setSegments(segs);
      // Identity colors for characters saved without one (ADR-0015).
      setCharacters(withIdentityColors(chars));
      if (scriptView) setScriptViewData(scriptView);
      else setScriptViewData(null);

      setGeneratingSegmentIds(prev => {
        const currentLiveIds = liveSegmentJobIdsRef.current;
        const next = new Set<string>();
        const initialProcessingIds = new Set(
          segs
            .filter(seg => seg.audio_status === 'processing')
            .map(seg => seg.id)
        );

        for (const id of prev) {
          const seg = segs.find((s: any) => s.id === id);
          if (!seg) continue;
          if (seg.audio_status === 'processing' || currentLiveIds.has(id)) {
            next.add(id);
            continue;
          }
          const pendingAt = pendingGenerationTimesRef.current.get(id) || 0;
          if (pendingGenerationIdsRef.current.has(id) && (Date.now() - pendingAt) < 10000) {
            next.add(id);
            continue;
          }
          pendingGenerationIdsRef.current.delete(id);
          pendingGenerationTimesRef.current.delete(id);
        }

        for (const id of initialProcessingIds) {
          if (!currentLiveIds.has(id)) {
            next.add(id);
          }
        }

        return next.size === prev.size && [...next].every(id => prev.has(id)) ? prev : next;
      });
    } catch (e) {
      if (isStale()) return 'done';
      console.error(`Failed to load chapter (${source})`, e);
      if ((e as { status?: number })?.status === 404) {
        // Chapter deleted while viewing / bad deep link — clear stale
        // chapter/segment/character state and surface an explicit
        // not-found indicator rather than leaving old content visible.
        setChapterNotFound(true);
        setChapter(null);
        setSegments([]);
        setCharacters([]);
        setScriptViewData(null);
        return 'done';
      }
      return 'failed';
    } finally {
      if (!isStale()) {
        if (shouldLogLoadTimings) {
          recordStudioDebugSnapshot('load:chapter view complete', {
            chapterId,
            projectId,
            source,
            ms: Math.round(performance.now() - loadStartedAt),
          });
        }
        setLoading(false);
        setScriptViewLoading(false);
      }
    }
    return 'done';
  }, [chapterId, projectId, chapterVisit, setChapter, setTitle, setText, setLocalVoice, setSegments, setCharacters, setScriptViewData, setGeneratingSegmentIds, setLoading, setScriptViewLoading, setChapterNotFound]);

  // A load a save overtook is run once more so the refresh below the chapter
  // fetch still happens.
  const loadChapter = useCallback(async (source: string = 'unknown') => {
    const outcome = await loadOnce(source);
    return outcome === 'overtaken' ? loadOnce(source) : outcome;
  }, [loadOnce]);

  // The user chose to drop a text draft the server refused: forget it, so the
  // next load applies the server's text and its revision. Saving stays paused
  // until that text is in, or autosave would send the old draft again.
  const loadServerCopy = useCallback(async () => {
    if (!chapterVisit.isCurrent()) return;
    lastLoadedTextRef.current = undefined;
    await loadChapter('server-copy');
    if (chapterVisit.isCurrent() && lastLoadedTextRef.current !== undefined) setSaveConflictError(null);
  }, [chapterVisit, loadChapter, setSaveConflictError]);

  // Studio may be restarting when the editor opens; try until the chapter is in.
  useEffect(() => {
    let ended = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const load = async (source: string) => {
      if (await loadChapter(source) !== 'failed' || ended) return;
      retryTimer = setTimeout(() => { void load('mount-retry'); }, LOAD_RETRY_MS);
    };
    void load('mount');
    return () => {
      ended = true;
      clearTimeout(retryTimer);
    };
  }, [loadChapter]);

  // Websocket updates
  useEffect(() => {
    if (!chapterUpdate || chapterUpdate.chapterId !== chapterId || chapterUpdate.tick === 0) return;
    void loadChapter('chapter-update');
  }, [chapterUpdate, chapterId, loadChapter]);

  useEffect(() => {
    if (!segmentUpdate || segmentUpdate.chapterId !== chapterId || segmentUpdate.tick === 0) return;
    if (segmentRefreshTimerRef.current) clearTimeout(segmentRefreshTimerRef.current);
    segmentRefreshTimerRef.current = setTimeout(async () => {
        try {
        const [updatedSegments, updatedScript] = await Promise.all([
          api.fetchSegments(chapterId),
          api.fetchScriptView(chapterId).catch(() => null),
        ]);
        if (!chapterVisit.isCurrent()) return;
        setSegments(updatedSegments);
        if (updatedScript) setScriptViewData(updatedScript);
        setGeneratingSegmentIds(prev => {
          const next = new Set(prev);
          const currentLiveIds = liveSegmentJobIdsRef.current;
          for (const id of prev) {
            const seg = updatedSegments.find((s: any) => s.id === id);
            if (!seg) {
              next.delete(id);
              pendingGenerationIdsRef.current.delete(id);
              pendingGenerationTimesRef.current.delete(id);
              continue;
            }
            if (currentLiveIds.has(id) || seg.audio_status === 'processing') continue;
            const shouldClear = seg.audio_status === 'done' || seg.audio_status === 'error' || seg.audio_status === 'failed' || seg.audio_status === 'cancelled' || seg.audio_status === 'unprocessed';
            if (shouldClear) {
              next.delete(id);
              pendingGenerationIdsRef.current.delete(id);
              pendingGenerationTimesRef.current.delete(id);
              continue;
            }
          }
          return next.size !== prev.size ? next : prev;
        });
      } catch (e) { console.error("WS refresh failed", e); }
    }, 300);
  }, [segmentUpdate, chapterId, chapterVisit, setSegments, setScriptViewData, setGeneratingSegmentIds]);


  useEffect(() => {
    if (chapterJobs.length > 0) return;
    setGeneratingSegmentIds(prev => {
      if (prev.size === 0) return prev;
      const next = new Set(
        Array.from(prev).filter(id => {
          const seg = segments.find(s => s.id === id);
          if (!seg) return false;
          if (seg.audio_status === 'processing') return true;
          if (['done', 'error', 'failed', 'cancelled'].includes(seg.audio_status)) {
            pendingGenerationIdsRef.current.delete(id);
            pendingGenerationTimesRef.current.delete(id);
            return false;
          }
          return true;
        })
      );
      return next.size !== prev.size ? next : prev;
    });
  }, [chapterJobs, segments, setGeneratingSegmentIds]);

  const hasRenderedOutput = !!state.chapter?.audio_file_path || !!state.chapter?.has_wav || !!state.chapter?.has_mp3 || !!state.chapter?.has_m4a;
  const jobLooksPendingCompletion = useMemo(() => {
    const mainJob = pickRelevantJob(
      chapterJobs.filter(j => (j.render_group_count ?? 0) > 0 || !j.segment_ids || j.segment_ids.length === 0),
      true
    );
    return mainJob?.status === 'done' && !hasRenderedOutput && state.chapter?.audio_status !== 'processing';
  }, [chapterJobs, hasRenderedOutput, state.chapter?.audio_status]);
  
  const needsCompletionRefresh = jobLooksPendingCompletion || (state.chapter?.audio_status === 'processing' && !chapterJobs.some(j => ['queued', 'waiting_for_resources', 'preparing', 'running', 'finalizing'].includes(j.status)));

  useEffect(() => {
    if (completionPollTimerRef.current) {
      clearTimeout(completionPollTimerRef.current);
      completionPollTimerRef.current = null;
    }
    if (!needsCompletionRefresh) {
      completionPollAttemptsRef.current = 0;
      return;
    }
    if (completionPollAttemptsRef.current >= 30) return;
    let cancelled = false;
    const scheduleNextPoll = () => {
      if (cancelled || completionPollAttemptsRef.current >= 30) return;
      completionPollTimerRef.current = setTimeout(async () => {
        completionPollTimerRef.current = null;
        if (cancelled) return;
        completionPollAttemptsRef.current += 1;
        try { await loadChapter('completion-refresh'); } 
        catch (e) { console.error("Completion refresh failed", e); }
        if (!cancelled) scheduleNextPoll();
      }, 1000);
    };
    scheduleNextPoll();
    return () => {
      cancelled = true;
      if (completionPollTimerRef.current) {
        clearTimeout(completionPollTimerRef.current);
        completionPollTimerRef.current = null;
      }
    };
  }, [needsCompletionRefresh, chapterId, loadChapter]);

  return { loadChapter, loadServerCopy, chapterVisit, markSaved, getTextBaseRevision, liveSegmentJobIds, hasRenderedOutput };
};
