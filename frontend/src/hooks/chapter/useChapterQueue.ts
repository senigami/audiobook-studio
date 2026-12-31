import { useCallback, useMemo, useRef, useEffect } from 'react';
import { api } from '@/api';
import { resolveVoiceEngineStatus } from '@/utils/chapterEditorHelpers';
import { getDefaultVoiceProfileName } from '@/utils/voiceProfiles';
import { pickRelevantJob } from '@/utils/jobSelection';
import { shouldEnableStudioDebugLogging, recordStudioDebugSnapshot } from '@/utils/runtimeDebug';
import type { ChapterEditorState } from '@/hooks/chapter/useChapterEditorState';
import type { ChapterVisit } from '@/hooks/chapter/useChapterLoader';
import type { Job, SpeakerProfile, TtsEngine } from '@/types';

export const useChapterQueue = (
  state: ChapterEditorState,
  projectId: string,
  chapterId: string,
  speakerProfiles: SpeakerProfile[],
  engines: TtsEngine[],
  chapterJobs: Job[],
  loadChapter: (source?: string) => Promise<unknown>,
  liveSegmentJobIds: Set<string>,
  chapterVisit: ChapterVisit
) => {
  const {
    segments, setGeneratingSegmentIds, pendingGenerationIdsRef,
    pendingGenerationTimesRef, queueSyncTimerRef, setSubmitting
  } = state;
  const shouldLogLoadTimings = import.meta.env.DEV || shouldEnableStudioDebugLogging();

  const liveSegmentJobIdsRef = useRef(liveSegmentJobIds);
  useEffect(() => { liveSegmentJobIdsRef.current = liveSegmentJobIds; }, [liveSegmentJobIds]);

  const isCurrent = useCallback(() => chapterVisit.isCurrent(), [chapterVisit]);

  /** Resolves to the lines the server took; empty when it was refused. */
  const handleGenerate = useCallback(async (
    sids: string[], 
    effectiveSelectedVoice: string,
    onBlocked: (msg: string) => void
  ): Promise<string[]> => {
    if (!isCurrent()) return [];
    const uniqueIds = Array.from(new Set(sids));
    const freshIds = uniqueIds.filter(id => {
        const seg = segments.find(s => s.id === id);
        return !!seg
            && seg.audio_status !== 'processing'
            && !liveSegmentJobIdsRef.current.has(id)
            && !pendingGenerationIdsRef.current.has(id);
    });

    if (freshIds.length === 0) return [];

    const requiredVoiceNames = Array.from(new Set(
      freshIds
        .map(id => {
          const seg = segments.find(segment => segment.id === id);
          return (seg?.speaker_profile_name || effectiveSelectedVoice || getDefaultVoiceProfileName(speakerProfiles || []) || '').trim();
        })
        .filter(Boolean)
    ));
    const blockedVoice = requiredVoiceNames
      .map(name => resolveVoiceEngineStatus(name, engines, speakerProfiles))
      .find(status => !status.enabled);
      
    if (blockedVoice) {
      onBlocked(blockedVoice.message || 'This voice is unavailable.');
      return [];
    }

    const now = Date.now();
    freshIds.forEach(id => {
      pendingGenerationIdsRef.current.add(id);
      pendingGenerationTimesRef.current.set(id, now);
    });
    setGeneratingSegmentIds(prev => {
        const next = new Set(prev);
        freshIds.forEach(id => next.add(id));
        return next;
    });
    const requestStartedAt = performance.now();
    try {
        await api.generateSegments(freshIds, effectiveSelectedVoice || undefined);
        if (shouldLogLoadTimings) {
          recordStudioDebugSnapshot('queue:segment batch queued', {
            chapterId,
            projectId,
            count: freshIds.length,
            ms: Math.round(performance.now() - requestStartedAt),
          });
        }
        return freshIds;
    } catch (e) {
        console.error(e);
        freshIds.forEach(id => {
            pendingGenerationIdsRef.current.delete(id);
            pendingGenerationTimesRef.current.delete(id);
        });
        if (!isCurrent()) return [];
        onBlocked(e instanceof Error ? e.message : 'This segment could not be queued.');
        setGeneratingSegmentIds(prev => {
            const next = new Set(prev);
            freshIds.forEach(id => next.delete(id));
            return next;
        });
        return [];
    }
  }, [segments, speakerProfiles, engines, isCurrent, setGeneratingSegmentIds, pendingGenerationIdsRef, pendingGenerationTimesRef]);

  /** Resolves true once the server has taken the render, false when it was refused
   *  or the chapter already had a job, which may cover other lines. */
  const executeQueue = useCallback(async (
    effectiveSelectedVoice: string,
    onBlocked: (msg: string) => void,
    onSuccess: (msg: string) => void,
    force: boolean = false
  ): Promise<boolean> => {
    if (!isCurrent()) return false;
    const queueVoiceStatus = resolveVoiceEngineStatus(effectiveSelectedVoice || getDefaultVoiceProfileName(speakerProfiles || []), engines, speakerProfiles);
    if (!queueVoiceStatus.enabled) {
      onBlocked(queueVoiceStatus.message || 'The selected voice is unavailable.');
      return false;
    }
    if (queueSyncTimerRef.current) {
      clearTimeout(queueSyncTimerRef.current);
      queueSyncTimerRef.current = null;
    }
    setSubmitting(true);
    const queueStartedAt = performance.now();
    let accepted = false;
    try {
        onSuccess('Queued. Keep this page open to watch progress.');
        const queued = await api.addProcessingQueue(projectId, chapterId, 0, effectiveSelectedVoice || undefined, force);
        accepted = !queued?.already_queued;
        if (shouldLogLoadTimings) {
          recordStudioDebugSnapshot('queue:chapter submitted', {
            projectId,
            chapterId,
            ms: Math.round(performance.now() - queueStartedAt),
          });
        }
        await loadChapter('queue-submit');
        if (!isCurrent()) return accepted;
        queueSyncTimerRef.current = setTimeout(async () => {
          queueSyncTimerRef.current = null;
          try { await loadChapter('queue-sync-delay'); } 
          catch (e) { console.error("Delayed queue sync failed", e); }
        }, 1000);
    } catch (e) {
        onBlocked(e instanceof Error ? e.message : 'Failed to queue chapter.');
    } finally { setSubmitting(false); }
    return accepted;
  }, [chapterId, projectId, speakerProfiles, engines, loadChapter, isCurrent, queueSyncTimerRef, setSubmitting]);

  const generatingSegmentJob = useMemo(() => {
    return pickRelevantJob(chapterJobs, true);
  }, [chapterJobs]);

  return {
    handleGenerate,
    executeQueue,
    generatingSegmentJob
  };
};
