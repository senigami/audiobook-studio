import { useCallback, useRef, useEffect, useLayoutEffect, useState } from 'react';
import { api } from '@/api';
import { dismissToastByKey, emitToast } from '@/utils/toast';
import { emitSaveFailed } from '@/utils/saveFeedback';
import { resolveDefaultVariantName } from '@/utils/chapterEditorHelpers';
import type { ChapterEditorState } from '@/hooks/chapter/useChapterEditorState';
import type { ChapterVisit } from '@/hooks/chapter/useChapterLoader';
import type { Character, Speaker, SpeakerProfile, ScriptAssignment, ScriptRangeAssignment, ScriptSpan } from '@/types';
import type { PerformanceData } from '@/types/performanceScript';
import {
  MutationCollector,
  type MutationCollectorCallbacks,
} from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/MutationCollector';

// Placeholder until the first layout effect hands the collector live callbacks.
const IDLE_CALLBACKS: MutationCollectorCallbacks = {
  getRevisionId: () => null,
  adoptRevision: () => undefined,
  onFlushSuccess: () => undefined,
  onConflict: () => undefined,
  onError: () => undefined,
};

/** Extra fields a paint can carry beyond the voice. */
export interface AssignExtras {
  /** Left undefined, the line keeps its annotation; null clears it. */
  performanceData?: PerformanceData | null;
  keepVoice?: boolean;
}

function applyEntryOptimistically(span: ScriptSpan, entry: ScriptAssignment): ScriptSpan {
  const characterId = entry.character_id ?? null;
  const profileName = entry.speaker_profile_name ?? null;
  const voiceChanged = span.character_id !== characterId || span.speaker_profile_name !== profileName;
  const next: ScriptSpan = {
    ...span,
    character_id: characterId,
    speaker_profile_name: profileName,
    status: (span.status === 'rendered' && voiceChanged) ? 'draft' : span.status,
  };
  if ('performance_data' in entry) next.performance_data = entry.performance_data ?? null;
  return next;
}

export const useChapterAssignments = (
  state: ChapterEditorState,
  chapterId: string,
  characters: Character[],
  speakers: Speaker[],
  speakerProfiles: SpeakerProfile[],
  loadChapter: (source?: string) => Promise<void>,
  chapterVisit: ChapterVisit
) => {
  const {
    scriptViewData, setScriptViewData, setSegments,
  } = state;

  const isCurrent = useCallback(() => chapterVisit.isCurrent(), [chapterVisit]);

  // The latest known base_revision_id, updated synchronously when a response
  // arrives so the next queued write sends it before React re-renders.
  const latestRevisionIdRef = useRef<string | null>(scriptViewData?.base_revision_id ?? null);

  // Keep the ref in sync whenever the canonical state changes (e.g. on loadChapter).
  useEffect(() => {
    latestRevisionIdRef.current = scriptViewData?.base_revision_id ?? null;
  }, [scriptViewData?.base_revision_id]);

  // Set while a write the person made is not on the server.
  const [assignFailed, setAssignFailed] = useState(false);
  const latestSpansRef = useRef(scriptViewData?.spans ?? []);
  useEffect(() => {
    latestSpansRef.current = scriptViewData?.spans ?? [];
  }, [scriptViewData?.spans]);
  const toastKey = `assignment-failed-${chapterId}`;
  // While Try again is on offer, later saves must not make the status say Saved.
  const retryOfferedRef = useRef(false);

  // Each paint passes its own conflict handler; the collector reports a
  // conflict once, for whichever paint was latest.
  const onConflictRef = useRef<(() => void) | undefined>(undefined);

  const buildCallbacks = (): MutationCollectorCallbacks => ({
    getRevisionId: () => latestRevisionIdRef.current,
    adoptRevision: (revisionId) => {
      latestRevisionIdRef.current = revisionId;
    },
    onFlushSuccess: (result, settled) => {
      if (!settled || !isCurrent()) return;
      setScriptViewData(result);
      void api.fetchSegments(chapterId).then((updatedSegs) => {
        if (isCurrent()) setSegments(updatedSegs);
      }).catch((e) => console.error('Segment refresh after assignment failed', e));
    },
    onConflict: () => {
      setAssignFailed(true);
      onConflictRef.current?.();
    },
    onError: (e, words) => {
      console.error('Script assignment failed', e);
      const { status, message } = e as { status?: number; message?: string };
      setAssignFailed(true);
      if (words !== undefined) {
        emitSaveFailed("Couldn't save that paint", `\u201c${words}\u201d changed before it could be saved. Paint it again.`);
      } else if (status === 409 && message) {
        // The server's own refusal: sending it again would be refused again.
        emitToast(message, undefined, { tone: 'error' });
      } else {
        retryOfferedRef.current = true;
        emitSaveFailed("Couldn't save your change", 'It is not on the chapter yet.', () => {
          retryOfferedRef.current = false;
          setAssignFailed(false);
          void collector.retry(latestSpansRef.current);
        }, toastKey);
      }
      void loadChapter('assignment-error-rollback');
    },
  });

  // One collector per hook instance; its queue survives re-renders.
  const [collector] = useState(() => new MutationCollector(chapterId, IDLE_CALLBACKS));
  // Fresh closures after every render, before any event handler can run.
  useLayoutEffect(() => {
    collector.configure(chapterId, buildCallbacks());
  });
  // Leaving drops the kept writes, so their Try again goes too.
  useEffect(() => () => {
    collector.clear();
    dismissToastByKey(toastKey);
    retryOfferedRef.current = false;
    setAssignFailed(false);
  }, [collector]);
  // A new gesture starts clean only when nothing earlier is still unsaved.
  const startWrite = useCallback(() => {
    if (!collector.busy && !retryOfferedRef.current) setAssignFailed(false);
  }, [collector]);

  const resolveVoice = useCallback((selectedCharacterId: string | null, selectedProfileName: string | null) => {
    const isClearing = !selectedCharacterId || selectedCharacterId === 'CLEAR_ASSIGNMENT';
    return {
      characterId: isClearing ? null : selectedCharacterId,
      profileName: isClearing ? null : (selectedProfileName || resolveDefaultVariantName(selectedCharacterId, characters, speakers, speakerProfiles)),
    };
  }, [characters, speakers, speakerProfiles]);

  /** Paint several entries as one gesture: optimistic now, written in order. */
  const handleScriptAssignEntries = useCallback(async (
    entries: ScriptAssignment[],
    onConflict?: () => void
  ) => {
    if (!scriptViewData || !isCurrent() || entries.length === 0) return;
    onConflictRef.current = onConflict;
    startWrite();
    setScriptViewData(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        spans: prev.spans.map(span => {
          let next = span;
          for (const entry of entries) {
            if (entry.span_ids.includes(span.id)) next = applyEntryOptimistically(next, entry);
          }
          return next;
        }),
      };
    });
    entries.forEach(entry => collector.enqueueAssign(entry));
    // A click is a whole gesture: flush at its end rather than waiting for the timer.
    await collector.flush();
  }, [scriptViewData, isCurrent, setScriptViewData, collector, startWrite]);

  const handleScriptAssign = useCallback(async (
    spanIds: string[],
    selectedCharacterId: string | null,
    selectedProfileName: string | null,
    onConflict?: () => void,
    extras?: AssignExtras
  ) => {
    const { characterId, profileName } = resolveVoice(selectedCharacterId, selectedProfileName);
    const entry: ScriptAssignment = {
      span_ids: spanIds,
      character_id: characterId,
      speaker_profile_name: profileName,
    };
    if (extras && 'performanceData' in extras) entry.performance_data = extras.performanceData ?? null;
    await handleScriptAssignEntries([entry], onConflict);
  }, [resolveVoice, handleScriptAssignEntries]);

  const handleScriptAssignRange = useCallback(async (
    range: ScriptRangeAssignment,
    selectedCharacterId: string | null,
    selectedProfileName: string | null,
    onConflict?: () => void,
    extras?: AssignExtras
  ) => {
    if (!scriptViewData || !selectedCharacterId || !isCurrent()) return;
    // A cue change keeps the line's voice as it is, including a voice with no character.
    const { characterId, profileName } = extras?.keepVoice
      ? { characterId: selectedCharacterId === 'CLEAR_ASSIGNMENT' ? null : selectedCharacterId, profileName: selectedProfileName }
      : resolveVoice(selectedCharacterId, selectedProfileName);
    const entry: ScriptRangeAssignment = {
      ...range,
      character_id: characterId,
      speaker_profile_name: profileName,
    };
    if (extras && 'performanceData' in extras) entry.performance_data = extras.performanceData ?? null;
    onConflictRef.current = onConflict;
    // No optimistic paint: the server decides where the split lands.
    startWrite();
    collector.enqueueRangeAssign(entry, scriptViewData.spans);
    await collector.flush();
  }, [scriptViewData, isCurrent, resolveVoice, collector, startWrite]);

  /** Send anything still queued (gesture end, leaving Cast). */
  const flushAssignments = useCallback(() => collector.flush(), [collector]);

  const handleParagraphBulkAssign = useCallback(async (
    segmentIds: string[],
    selectedCharacterId: string | null,
    selectedProfileName: string | null
  ) => {
    if (!selectedCharacterId || !isCurrent()) return;
    const isClearing = selectedCharacterId === 'CLEAR_ASSIGNMENT';
    const characterId = isClearing ? null : selectedCharacterId;
    const profileName = isClearing ? null : (selectedProfileName || resolveDefaultVariantName(selectedCharacterId, characters, speakers, speakerProfiles));
    
    setSegments(prev => prev.map(s => segmentIds.includes(s.id) ? { 
        ...s, character_id: characterId, speaker_profile_name: profileName, 
        audio_status: isClearing ? s.audio_status : 'unprocessed'
    } : s));

    try {
        await api.updateSegmentsBulk(segmentIds, { 
            character_id: characterId, speaker_profile_name: profileName,
            audio_status: isClearing ? undefined : 'unprocessed'
        });
    } catch (e) { console.error("Bulk assign failed", e); }
  }, [characters, speakers, speakerProfiles, isCurrent, setSegments]);

  const handleParagraphBulkReset = useCallback(async (segmentIds: string[]) => {
    if (!isCurrent()) return;
    setSegments(prev => prev.map(s => segmentIds.includes(s.id) ? { ...s, character_id: null, speaker_profile_name: null } : s));
    try { await api.updateSegmentsBulk(segmentIds, { character_id: null, speaker_profile_name: null }); }
    catch (e) { console.error("Bulk reset failed", e); }
  }, [isCurrent, setSegments]);

  return {
    handleScriptAssign,
    handleScriptAssignRange,
    handleScriptAssignEntries,
    flushAssignments,
    assignFailed,
    handleParagraphBulkAssign,
    handleParagraphBulkReset
  };
};
