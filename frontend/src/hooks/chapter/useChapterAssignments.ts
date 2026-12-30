import { useCallback, useRef, useEffect, useLayoutEffect, useState } from 'react';
import { api } from '@/api';
import { dismissToastByKey, emitToast, TOAST_ERROR_ACTION_MS } from '@/utils/toast';
import { resolveDefaultVariantName } from '@/utils/chapterEditorHelpers';
import type { ChapterEditorState } from '@/hooks/chapter/useChapterEditorState';
import type { ChapterVisit } from '@/hooks/chapter/useChapterLoader';
import type { Character, Speaker, SpeakerProfile, ScriptAssignment, ScriptRangeAssignment, ScriptSpan, ScriptViewResponse } from '@/types';
import type { PerformanceData } from '@/types/performanceScript';
import type { RemovedCue } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/cueUndo';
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
  reload: async () => null,
};

/** Each lost paint by its first few words, five paints at most. */
function nameAll(paints: string[]): string {
  const names = paints.slice(0, 5).map((words) => {
    const all = words.split(/\s+/);
    return `\u201c${all.slice(0, 4).join(' ')}${all.length > 4 ? '\u2026' : ''}\u201d`;
  });
  const last = paints.length > 5 ? `${paints.length - 5} more` : names.pop();
  return names.length > 0 ? `${names.join(', ')} and ${last}` : String(last);
}

/** Extra fields a paint can carry beyond the voice. */
export interface AssignExtras {
  /** Left undefined, the line keeps its annotation; null clears it. */
  performanceData?: PerformanceData | null;
  keepVoice?: boolean;
  /** Called if the paint cannot be saved. */
  onLost?: () => void;
  /** Called each time some of the paint is saved, with the cues that save removed. */
  onSaved?: (removed: RemovedCue[]) => void;
  /** The lines the person saw, when they acted earlier than this call. */
  seen?: ScriptSpan[];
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
  chapterVisit: ChapterVisit
) => {
  const {
    scriptViewData, setScriptViewData, setSegments,
  } = state;

  const isCurrent = useCallback(() => chapterVisit.isCurrent(), [chapterVisit]);

  // The latest known base_revision_id, updated synchronously when a response
  // arrives so the next queued write sends it before React re-renders.
  const latestRevisionIdRef = useRef<string | null>(scriptViewData?.base_revision_id ?? null);

  // Set from a failed save until a paint made after it works.
  const [assignFailed, setAssignFailed] = useState(false);
  const [assignPending, setAssignPending] = useState(false);
  const toastKey = `assignment-failed-${chapterId}`;

  // Each paint passes its own conflict handler; the collector reports a
  // conflict once, for whichever paint was latest.
  const onConflictRef = useRef<(() => void) | undefined>(undefined);
  // The chapter as the server last had it, to show again when it cannot be read.
  const savedViewRef = useRef<ScriptViewResponse | null>(null);

  const buildCallbacks = (): MutationCollectorCallbacks => ({
    getRevisionId: () => latestRevisionIdRef.current,
    adoptRevision: (revisionId) => {
      latestRevisionIdRef.current = revisionId;
    },
    onFlushSuccess: (result, settled, afterFailure) => {
      savedViewRef.current = result;
      if (afterFailure) setAssignFailed(false);
      if (!settled || !isCurrent()) return;
      showView(result);
    },
    onWaiting: setAssignPending,
    onConflict: () => {
      setAssignFailed(true);
      onConflictRef.current?.();
    },
    onError: (e, lost) => {
      console.error('Script assignment failed', e);
      const { status, message } = (e ?? {}) as { status?: number; message?: string };
      setAssignFailed(true);
      const stays = { tone: 'error', ms: TOAST_ERROR_ACTION_MS } as const;
      if (status === 409 && message) {
        emitToast(message, undefined, stays);
        return;
      }
      const cues = lost.filter((paint) => paint.cue).length;
      const removals = lost.filter((paint) => paint.cue === 'remove').length;
      const named = lost.length === 0 ? 'your change' : nameAll(lost.map((paint) => paint.words));
      let text = `Couldn't save the changes to ${named}. Make those changes again.`;
      if (lost.length === 0) text = `Couldn't save ${named}. Paint it again.`;
      else if (removals === lost.length) text = `Couldn't remove the cue for ${named}. Remove it again.`;
      else if (cues === lost.length && removals === 0) text = `Couldn't save the cue for ${named}. Add it again.`;
      else if (cues === 0) text = `Couldn't save the voice for ${named}. Paint ${lost.length > 1 ? 'them' : 'it'} again.`;
      // One message for the run, naming everything lost so far.
      dismissToastByKey(toastKey);
      emitToast(text, undefined, { ...stays, key: toastKey });
    },
    reload: async () => {
      try {
        const view = await api.fetchScriptView(chapterId);
        if (!isCurrent()) return null;
        latestRevisionIdRef.current = view.base_revision_id;
        savedViewRef.current = view;
        showView(view);
        return view.spans;
      } catch (e) {
        console.error('Reload after a failed assignment failed', e);
        // Take back what was shown but never saved.
        if (isCurrent() && savedViewRef.current) setScriptViewData(savedViewRef.current);
        return null;
      }
    },
  });

  const showView = (view: ScriptViewResponse) => {
    setScriptViewData(view);
    void api.fetchSegments(chapterId).then((updatedSegs) => {
      if (isCurrent()) setSegments(updatedSegs);
    }).catch((e) => console.error('Segment refresh after assignment failed', e));
  };

  // One collector per hook instance; its queue survives re-renders.
  const [collector] = useState(() => new MutationCollector(chapterId, IDLE_CALLBACKS));
  // Fresh closures after every render, before any event handler can run.
  useLayoutEffect(() => {
    collector.configure(chapterId, buildCallbacks());
  });
  // A redraw with a new revision is a newer server copy (e.g. on loadChapter).
  // In a layout effect, so no click can fall between the redraw and this.
  useLayoutEffect(() => {
    latestRevisionIdRef.current = scriptViewData?.base_revision_id ?? null;
    if (scriptViewData?.chapter_id === chapterId) collector.see(scriptViewData.spans);
  }, [collector, chapterId, scriptViewData?.base_revision_id]);
  useEffect(() => () => {
    collector.clear();
    setAssignFailed(false);
  }, [collector]);

  // With nothing in flight and no save waiting for its redraw, what is on
  // screen is what the server has.
  const noteSaved = useCallback(() => {
    const drawn = scriptViewData?.base_revision_id === latestRevisionIdRef.current;
    if (drawn && !collector.busy && collector.pending === 0) savedViewRef.current = scriptViewData;
  }, [collector, scriptViewData]);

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
    onConflict?: () => void,
    options?: Pick<AssignExtras, 'keepVoice' | 'onLost' | 'onSaved' | 'seen'>
  ) => {
    if (!scriptViewData || !isCurrent() || entries.length === 0) return;
    onConflictRef.current = onConflict;
    noteSaved();
    const seen = options?.seen ?? scriptViewData.spans;
    const seenText = new Map(seen.map(span => [span.id, span.text]));
    setScriptViewData(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        spans: prev.spans.map(span => {
          let next = span;
          // An id whose text has changed since no longer names what was clicked.
          if (seenText.get(span.id) !== span.text) return next;
          for (const entry of entries) {
            if (!entry.span_ids.includes(span.id)) continue;
            // A cue change leaves the voice the line has now.
            next = applyEntryOptimistically(next, options?.keepVoice
              ? { ...entry, character_id: next.character_id, speaker_profile_name: next.speaker_profile_name }
              : entry);
          }
          return next;
        }),
      };
    });
    if (options?.keepVoice) collector.enqueueCue(entries, seen, options.onLost, options.onSaved);
    else collector.together(() => entries.forEach(entry => collector.enqueueAssign(entry, seen, false, options?.onLost, options?.onSaved)));
    // A click is a whole gesture: flush at its end rather than waiting for the timer.
    await collector.flush();
  }, [scriptViewData, isCurrent, setScriptViewData, collector, noteSaved]);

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
    await handleScriptAssignEntries([entry], onConflict, extras);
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
    noteSaved();
    collector.enqueueRangeAssign(entry, extras?.seen ?? scriptViewData.spans, extras?.keepVoice, extras?.onLost, extras?.onSaved);
    await collector.flush();
  }, [scriptViewData, isCurrent, resolveVoice, collector, noteSaved]);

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
    assignPending,
    handleParagraphBulkAssign,
    handleParagraphBulkReset
  };
};
