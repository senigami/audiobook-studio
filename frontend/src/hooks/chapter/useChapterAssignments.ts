import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { api } from '@/api';
import { dismissToastByKey, emitToast, TOAST_ERROR_ACTION_MS } from '@/utils/toast';
import { resolveDefaultVariantName } from '@/utils/chapterEditorHelpers';
import type { ChapterEditorState } from '@/hooks/chapter/useChapterEditorState';
import type { ChapterVisit } from '@/hooks/chapter/useChapterLoader';
import type { Character, Speaker, SpeakerProfile, ScriptAssignment, ScriptRangeAssignment, ScriptSpan, ScriptViewResponse } from '@/types';
import type { PerformanceData } from '@/types/performanceScript';
import {
  MutationCollector,
  type MutationCollectorCallbacks,
  type OnSaved as MutationCollectorSaved,
  type SavedChange,
} from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/MutationCollector';
import { askBeforeClosing, isOpenChapter, leftSaving } from '@/utils/paintsLeftSaving';

// Placeholder until the first layout effect hands the collector live callbacks.
const IDLE_CALLBACKS: MutationCollectorCallbacks = {
  getRevisionId: () => null,
  adoptRevision: () => undefined,
  onFlushSuccess: () => undefined,
  onConflict: () => undefined,
  onError: () => undefined,
  reload: async () => null,
};

/** One chapter's paints. It keeps its own ids, so it can finish after Cast has left. */
function newPaints(chapterId: string) {
  return {
    chapterId,
    collector: new MutationCollector(chapterId, IDLE_CALLBACKS),
    /** The latest known base_revision_id, set before React re-renders. */
    revisionId: null as string | null,
    /** The chapter as the server last had it, to show again when it cannot be read. */
    savedView: null as ScriptViewResponse | null,
    onConflict: undefined as (() => void) | undefined,
    /** Told what each save changed, also after Cast has left. */
    watch: undefined as ((saved: SavedChange) => void) | undefined,
    /** False once Cast has left this chapter: nothing may touch the screen then. */
    shown: false,
    title: undefined as string | undefined,
  };
}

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
  /** Called each time some of the paint is saved. */
  onSaved?: MutationCollectorSaved;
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

  // Set from a failed save until a paint made after it works.
  const [assignFailed, setAssignFailed] = useState(false);
  const [assignPending, setAssignPending] = useState(false);
  const toastKey = `assignment-failed-${chapterId}`;

  const paints = useMemo(() => newPaints(chapterId), [chapterId]);
  const { collector } = paints;

  const buildCallbacks = (): MutationCollectorCallbacks => ({
    getRevisionId: () => paints.revisionId,
    adoptRevision: (revisionId) => {
      paints.revisionId = revisionId;
    },
    onFlushSuccess: (result, settled, afterFailure) => {
      paints.savedView = result;
      if (!paints.shown) return;
      if (afterFailure) setAssignFailed(false);
      if (!settled || !isCurrent()) return;
      showView(result);
    },
    onWaiting: (waiting) => {
      if (paints.shown) setAssignPending(waiting);
    },
    onSaved: (saved) => paints.watch?.(saved),
    onConflict: () => {
      // With Cast gone there is no dialog to raise; onError still names the words.
      if (!paints.shown) return;
      setAssignFailed(true);
      paints.onConflict?.();
    },
    onError: (e, lost) => {
      console.error('Script assignment failed', e);
      const { status, message } = (e ?? {}) as { status?: number; message?: string };
      if (paints.shown) setAssignFailed(true);
      const stays = { tone: 'error', ms: TOAST_ERROR_ACTION_MS } as const;
      const elsewhere = !paints.shown && !isOpenChapter(chapterId) && paints.title;
      if (status === 409 && message) {
        emitToast(elsewhere ? `${paints.title}: ${message}` : message, undefined, stays);
        return;
      }
      const cues = lost.filter((paint) => paint.cue).length;
      const removals = lost.filter((paint) => paint.cue === 'remove').length;
      let named = lost.length === 0 ? 'your change' : nameAll(lost.map((paint) => paint.words));
      if (elsewhere) named += ` in \u201c${paints.title}\u201d`;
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
        paints.revisionId = view.base_revision_id;
        paints.savedView = view;
        if (paints.shown && isCurrent()) showView(view);
        return view.spans;
      } catch (e) {
        console.error('Reload after a failed assignment failed', e);
        if ((e as { status?: number })?.status === 404) return 'gone';
        // Take back what was shown but never saved.
        if (paints.shown && isCurrent() && paints.savedView) setScriptViewData(paints.savedView);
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

  // Fresh closures after every render, before any event handler can run.
  useLayoutEffect(() => {
    paints.title = state.chapter?.title ?? paints.title;
    collector.configure(chapterId, buildCallbacks());
  });
  useLayoutEffect(() => {
    paints.shown = true;
    return () => { paints.shown = false; };
  }, [paints]);
  // A redraw with a new revision is a newer server copy (e.g. on loadChapter).
  // In a layout effect, so no click can fall between the redraw and this.
  useLayoutEffect(() => {
    paints.revisionId = scriptViewData?.base_revision_id ?? null;
    if (scriptViewData?.chapter_id === chapterId) collector.see(scriptViewData.spans);
  }, [paints, chapterId, scriptViewData?.base_revision_id]);
  // Leaving sends what is still waiting; whoever reads this chapter next waits.
  useEffect(() => () => {
    if (collector.busy || collector.pending > 0) leftSaving(paints.chapterId, collector.flush());
    setAssignFailed(false);
    setAssignPending(false);
  }, [paints]);

  useEffect(() => (assignPending ? askBeforeClosing() : undefined), [assignPending]);

  // With nothing in flight and no save waiting for its redraw, what is on
  // screen is what the server has.
  const noteSaved = useCallback(() => {
    const drawn = scriptViewData?.base_revision_id === paints.revisionId;
    if (drawn && !collector.busy && collector.pending === 0) paints.savedView = scriptViewData;
  }, [paints, scriptViewData]);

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
    paints.onConflict = onConflict;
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
  }, [scriptViewData, isCurrent, setScriptViewData, paints, noteSaved]);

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
    paints.onConflict = onConflict;
    // No optimistic paint: the server decides where the split lands.
    noteSaved();
    collector.enqueueRangeAssign(entry, extras?.seen ?? scriptViewData.spans, extras?.keepVoice, extras?.onLost, extras?.onSaved);
    await collector.flush();
  }, [scriptViewData, isCurrent, resolveVoice, paints, noteSaved]);

  const watchSaves = useCallback((watch: (saved: SavedChange) => void) => { paints.watch = watch; }, [paints]);

  /** Send anything still queued; resolves to the lines the server is known to have. */
  const flushAssignments = useCallback(() => collector.flush().then(() => collector.lines), [collector]);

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
    watchSaves,
    assignFailed,
    assignPending,
    handleParagraphBulkAssign,
    handleParagraphBulkReset
  };
};
