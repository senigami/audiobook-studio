import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/api';
import { AddVoiceSheet, type NewCharacterRequest, type SheetAnchor, type VoiceChoice } from '@/pages/Book/studio/AddVoiceSheet';
import { ensureProfileForVoice } from '@/pages/Book/studio/addVoiceActions';
import { dismissToastByKey, emitToast, TOAST_UNDO_MS } from '@/utils/toast';
import { nextCharacterColor } from '@/utils/characterColors';
import { formatVoiceEngineLabel, getVoiceProfileEngine } from '@/utils/voiceProfiles';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Mic2 } from 'lucide-react';
import { ConfirmModal } from '@/components/overlays/ConfirmModal';
import { FirstStartNote } from '@/components/FirstStartNote';
import { voiceFirstStartEngine } from '@/utils/firstStart';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import { selectChapterEditorJobs } from '@/pages/Book/lib/chapterJobs';
import { AnalysisStrip } from '@/pages/Book/studio/AnalysisStrip';
import { CastPalette, CLEAR_ASSIGNMENT } from '@/pages/Book/studio/CastPalette';
import { RenderControlsStrip } from '@/pages/Book/studio/RenderControlsStrip';
import { useStudioChapter } from '@/pages/Book/studio/useStudioChapter';
import { QueueNotice } from '@/pages/ChapterEditor/components/QueueNotice';
import { ResyncPreviewModal } from '@/pages/ChapterEditor/components/ResyncPreviewModal';
import { ScriptView } from '@/pages/ChapterEditor/components/ScriptView';
import { ScriptViewFallback } from '@/pages/ChapterEditor/components/ScriptViewFallback';
import { useDirtyGuard } from '../DirtyGuardContext';
import type { DirectorsTool } from '../types';
import {
  InspectorContent,
  useCompactInspector,
  useModeExit,
  useWorkspaceActions,
  useWorkspaceStatus,
  useWorkspaceView,
} from '../WorkspaceContext';
import { PaintingHud } from '../PaintingHud';
import { ACTIVE_STATUSES } from '@/utils/jobStatus';
import { changedSpanIds, markSaved, markSavedOutside, markSent, stopTracking, trackCast, type CastTracker } from './modeExitRender';
import { castRenderAction, isRenderUpToDate } from './renderAction';
import { CueEditor } from './CueEditor';
import { cueIgnoredReason, engineForSpan, switchCueSetting } from './cueSupport';
import type { LineAnchor } from '@/pages/ChapterEditor/components/ScriptView';
import {
  cueData,
  isStageDirection,
  spanCue,
  stageDirectionData,
  type BrushSize,
  type CastToolKind,
  type PaintTarget,
} from '@/pages/ChapterEditor/castBrush';
import { ENGINES_CHANGED_EVENT } from '@/utils/engineEvents';
import type { ScriptAssignment, ScriptSpan } from '@/types';
import { emitChapterConflictToast } from '@/hooks/chapter/useChapterPersistence';
import { cuesUnder, restoreCues, type RemovedCue } from './cueUndo';
import type { PerformanceAnnotation } from '@/types/performanceScript';

interface CueTarget {
  target: PaintTarget;
  anchor: LineAnchor | null;
  /** The lines on screen when the editor opened; `target` names lines and words in these. */
  seen: ScriptSpan[];
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean(target.closest('[role="dialog"], [role="menu"], [role="listbox"]'));
}

/**
 * Cast mode — voice/speaker paint assignment. Ported from
 * `frontend/src/pages/Book/stages/StudioStage.tsx`.
 *
 * This resolves chapter/book context internally (INV-1, no props from
 * DirectorsConsole) exactly like StudioStage did.
 *
 * The inspector holds the tool (Select, Voice, Stage, Cue), the brush size
 * and the cast; a click on the canvas is resolved to the brush size by
 * ScriptView and painted here. Writes go through the chapter's mutation
 * collector, one request at a time.
 */
const CastToolBody: React.FC = () => {
  const {
    bookId,
    chapters,
    jobs,
    speakerProfiles,
    speakers,
    engines,
    segmentProgress,
    selectedVoice,
    globalDefaultVoice,
    segmentUpdate,
    chapterUpdate,
    projectVoiceStatus,
    effectiveProjectVoice,
  } = useBookDataContext();
  const waitingEngine = voiceFirstStartEngine(projectVoiceStatus, engines);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  // The chapter route is the one source for the active chapter (#366): the
  // workspace mounts Cast per chapter, so Cast never switches chapter in place.
  const { chapterId: routeChapterId } = useParams<{ chapterId?: string }>();
  // View, safe text and section numbers live in the workspace toolbar's View menu.
  const { viewMode, setViewMode, showSafeText, setShowSafeText, showNumbers, setShowNumbers } = useWorkspaceView();
  // Phone width with the sheet collapsed: the cast shows as voice chips.
  const compactInspector = useCompactInspector();
  const [voiceSheet, setVoiceSheet] = useState<{ mode: 'cast' | 'narrator'; anchor: SheetAnchor | null } | null>(null);
  const [extraInChapterIds, setExtraInChapterIds] = useState<ReadonlySet<string>>(() => new Set());
  const [tool, setTool] = useState<CastToolKind>('select');
  const [brushSize, setBrushSize] = useState<BrushSize>('sentence');
  const [matchVoiceArmed, setMatchVoiceArmed] = useState(false);
  const [cueTarget, setCueTarget] = useState<CueTarget | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const activeChapterId = routeChapterId || null;
  const selectedChapter = useMemo(
    () => chapters.find((chapter) => chapter.id === activeChapterId) || null,
    [chapters, activeChapterId],
  );
  const { job, chapterJobs } = selectChapterEditorJobs({
    jobs,
    projectId: bookId,
    chapterId: activeChapterId,
    chapterAudioStatus: selectedChapter?.audio_status,
    chapterHasRenderedOutput: Boolean(selectedChapter?.has_wav || selectedChapter?.has_mp3 || selectedChapter?.has_m4a),
  });

  const studio = useStudioChapter({
    chapterId: activeChapterId || '',
    projectId: bookId,
    speakerProfiles,
    speakers,
    engines,
    job,
    chapterJobs,
    segmentProgress,
    selectedVoice,
    defaultSpeakerProfile: globalDefaultVoice,
    segmentUpdate,
    chapterUpdate,
  });

  const {
    chapter,
    title,
    text,
    analysis,
    analyzing,
    scriptViewData,
    scriptViewLoading,
    segments,
    characters,
    handleGenerateWithFallback,
    renderAfterLeaving,
    firstSpanGroupNumber,
    handleScriptAssign,
    handleScriptAssignRange,
    handleScriptAssignEntries,
    flushAssignments,
    watchSaves,
    assignFailed,
    assignPending,
    chapterRenderPendingSegmentIds,
    chapterRenderDoneSegmentIds,
    chapterRenderRenderingSegmentIds,
    chapterRenderQueuedSegmentIds,
    chapterRenderPreparingSegmentIds,
    chapterRenderRenderingBatchProgressById,
    playingSegmentId,
    playingSegmentIds,
    playbackQueue,
    playSegment,
    handleSave,
    saveConflictError,
    loadServerCopy,
    saving,
    submitting,
    hasUnsavedChanges,
    exportingFormat,
    queueButtonLabel,
    queueButtonTitle,
    handleRequestResyncPreview,
    handleConfirmResync,
    handleExportAudio,
    handleCopyDebugState,
    handleQueue,
    canRenderChanges,
    handleRenderChanges,
    handleStopAll,
    status,
    setLiveBarSegmentProgress,
    handleProgressBarDebugSnapshot,
    confirmConfig,
    isPreviewingResync,
    resyncPreviewData,
    isResyncing,
    queueNotice,
    pageHandoff,
    setIsPreviewingResync,
    setConfirmConfig,
    loadChapter,
    selectedCharacterId,
    setSelectedCharacterId,
    selectedProfileName,
    setSelectedProfileName,
    handleUpdateCharacterColor,
    handlePromoteCharacter,
    handleDeleteCharacter,
    renderGroupCount,
    handleVoiceChange,
    chapterDefaultVoiceName,
    availableVoices,
  } = studio;

  // Dirty-exit guard (DirtyGuardContext.tsx): Cast's own toolbar already
  // saves unsaved title/text edits before its "Save & prev/next" navigation
  // (navigateToChapter below); registering the same signal here protects
  // DirectorsConsole's own rail-tab switching too. NOTE: this does NOT cover
  // ChapterWorkspaceHeader's separate prev/next chapter-nav arrows, which
  // navigate without saving — that is a known, separate gap (see report).
  const { setDirty } = useDirtyGuard();
  useEffect(() => {
    setDirty(hasUnsavedChanges, hasUnsavedChanges ? 'Unsaved chapter text edit' : undefined);
  }, [hasUnsavedChanges, setDirty]);

  const activeChapterIndex = useMemo(
    () => chapters.findIndex((chapter) => chapter.id === activeChapterId),
    [activeChapterId, chapters],
  );
  const previousChapterId = activeChapterIndex > 0 ? chapters[activeChapterIndex - 1]?.id ?? null : null;
  const nextChapterId = activeChapterIndex >= 0 && activeChapterIndex < chapters.length - 1
    ? chapters[activeChapterIndex + 1]?.id ?? null
    : null;

  const navigateToChapter = async (nextId: string | null) => {
    if (!nextId) return;
    const saved = await handleSave(title, text);
    if (!saved) {
      // The toast from the refusal may be long gone; say again why nothing moved.
      if (saveConflictError) emitChapterConflictToast(() => { void loadServerCopy(); });
      return;
    }
    const nextSearch = new URLSearchParams(searchParams);
    nextSearch.delete('chapter');
    const query = nextSearch.toString();
    navigate({ pathname: `/book/${bookId}/chapter/${nextId}`, search: query ? `?${query}` : '' });
  };

  // Leaving Cast queues a render of exactly the lines whose voice changed
  // since Cast opened on this chapter, or since the last render sent from it.
  // The switch does not wait for it.
  const trackerRef = useRef<CastTracker | null>(null);
  const latestSpansRef = useRef(scriptViewData?.spans);
  useLayoutEffect(() => {
    latestSpansRef.current = scriptViewData?.spans;
  });
  useEffect(() => {
    if (!scriptViewData || !activeChapterId) return;
    if (trackerRef.current?.chapterId === activeChapterId) return;
    const tracker = trackCast(activeChapterId, scriptViewData.spans);
    trackerRef.current = tracker;
    watchSaves?.((saved) => markSaved(tracker, saved));
  }, [scriptViewData, activeChapterId, watchSaves]);

  // Without this, leaving Cast renders the same lines a second time, which
  // throws away the chapter audio the first render just finished.
  const renderChapter = () => {
    const tracker = trackerRef.current;
    const atClick = scriptViewData?.spans;
    handleQueue((accepted) => {
      if (tracker && atClick) markSent(tracker, accepted.then((ok) => (ok ? atClick : [])));
    });
  };
  const renderChanges = () => {
    const tracker = trackerRef.current;
    const atClick = scriptViewData?.spans;
    handleRenderChanges((accepted) => {
      if (tracker && atClick) markSent(tracker, accepted.then((ok) => (ok ? atClick : [])));
    });
  };
  // Committing text can give lines new ids. The render promise settles after
  // the reload that brings them in, so read the lines then.
  const commitTextAndRender = () => {
    const tracker = trackerRef.current;
    void handleConfirmResync(true, (accepted) => {
      const atSend = new Map((latestSpansRef.current ?? []).map((span) => [span.id, span]));
      // A line painted while the render was being sent keeps its earlier voice here, so it still counts as changed.
      const covered = () => (latestSpansRef.current ?? []).map((span) => ({ ...(atSend.get(span.id) ?? span), text: span.text }));
      if (tracker) markSent(tracker, accepted.then((ok) => (ok ? covered() : [])), new Set(atSend.keys()));
    });
  };
  const renderLines = (spanIds: string[]) => {
    const tracker = trackerRef.current;
    const atClick = scriptViewData?.spans ?? [];
    const taken = handleGenerateWithFallback(spanIds);
    if (tracker) markSent(tracker, taken.then((ids) => atClick.filter((span) => ids.includes(span.id))));
  };

  useModeExit(() => {
    const tracker = trackerRef.current;
    trackerRef.current = null;
    stopTracking(tracker);
    if (!tracker || !scriptViewData || tracker.chapterId !== activeChapterId) return;
    // The server decides the new span IDs for a word paint. Wait for the
    // collector before comparing, including when the visible script is unchanged,
    // and for any render still being sent.
    void Promise.all([flushAssignments?.(), tracker.sending]).then(([saved]) => {
      // Saved lines only: the screen may still show a paint that failed.
      const changed = saved ? changedSpanIds(tracker, saved) : [];
      if (changed.length > 0) void renderAfterLeaving(changed);
    });
  });

  const spans = scriptViewData?.spans;
  const lineCount = spans?.length;
  // A line with no character is read by the Narrator (the book default), so
  // it is counted as such rather than as "unassigned". Stage directions are
  // never read.
  const narratorCount = spans?.filter((span) => !span.character_id && !isStageDirection(span)).length;
  useWorkspaceStatus({
    lines: lineCount,
    byNarrator: narratorCount,
    // A refused stale text save stays "Save failed" until the user loads the server copy.
    saveState: saving || assignPending ? 'saving' : saveConflictError || assignFailed ? 'error' : hasUnsavedChanges ? 'unsaved' : 'saved',
  });

  const jobActive = Boolean(job && ACTIVE_STATUSES.has(job.status));
  const renderAction = castRenderAction(queueButtonLabel, queueButtonTitle);
  useWorkspaceActions({
    onExport: (format) => void handleExportAudio(format),
    exportingFormat,
    onSaveAndPrev: previousChapterId ? () => void navigateToChapter(previousChapterId) : undefined,
    onSaveAndNext: nextChapterId ? () => void navigateToChapter(nextChapterId) : undefined,
    onCommitText: hasUnsavedChanges ? handleRequestResyncPreview : undefined,
    onRender: renderChapter,
    onComplete: queueButtonLabel === 'Complete' ? renderChapter : undefined,
    onRenderChanges: canRenderChanges && !jobActive ? renderChanges : undefined,
    renderLabel: renderAction.label,
    renderUpToDate: isRenderUpToDate(chapter),
    renderDisabled: submitting || saving || Boolean(renderAction.blockedReason),
    renderBlockedReason: renderAction.blockedReason,
    onStopRender: jobActive ? handleStopAll : undefined,
  });

  const armedCharacter = selectedCharacterId && selectedCharacterId !== CLEAR_ASSIGNMENT
    ? characters.find((char) => char.id === selectedCharacterId)
    : undefined;

  const showConflict = useCallback(() => setConfirmConfig({
    title: 'Assignment Conflict',
    message: 'This chapter was changed somewhere else, so your change was not saved. The page now shows the newest version. Paint the named words again.',
    onConfirm: () => setConfirmConfig(null),
    confirmText: 'OK',
    isAlert: true,
  }), [setConfirmConfig]);

  const spanById = useMemo(() => new Map((spans ?? []).map((span) => [span.id, span])), [spans]);
  const paintArmed = (tool === 'voice' && Boolean(selectedCharacterId)) || tool === 'stage' || tool === 'cue';
  const brushWord = brushSize === 'word' ? 'a word' : brushSize === 'paragraph' ? 'a paragraph' : 'a sentence';

  // `seen` is given when the words were picked before this click.
  const paintVoice = (target: PaintTarget, seen?: ScriptSpan[]) => {
    if (!selectedCharacterId) return;
    if (target.kind === 'range') {
      // A voice over a stage direction makes it speech again.
      const start = (seen ?? spans ?? []).find((span) => span.id === target.range.start_span_id);
      const extras = { ...(isStageDirection(start ?? {}) ? { performanceData: null } : {}), ...(seen ? { seen } : {}) };
      void handleScriptAssignRange(target.range, selectedCharacterId, selectedProfileName, showConflict, Object.keys(extras).length ? extras : undefined);
      return;
    }
    const lineById = seen ? new Map(seen.map((span) => [span.id, span])) : spanById;
    const stageIds = target.spanIds.filter((id) => isStageDirection(lineById.get(id) ?? {}));
    if (stageIds.length === 0) {
      if (seen) void handleScriptAssign(target.spanIds, selectedCharacterId, selectedProfileName, showConflict, { seen });
      else void handleScriptAssign(target.spanIds, selectedCharacterId, selectedProfileName, showConflict);
      return;
    }
    const isClearing = selectedCharacterId === CLEAR_ASSIGNMENT;
    const characterId = isClearing ? null : selectedCharacterId;
    const profileName = isClearing ? null : selectedProfileName;
    const spoken = target.spanIds.filter((id) => !stageIds.includes(id));
    const entries: ScriptAssignment[] = [];
    if (spoken.length > 0) entries.push({ span_ids: spoken, character_id: characterId, speaker_profile_name: profileName });
    entries.push({ span_ids: stageIds, character_id: characterId, speaker_profile_name: profileName, performance_data: null });
    if (seen) void handleScriptAssignEntries(entries, showConflict, { seen });
    else void handleScriptAssignEntries(entries, showConflict);
  };

  const paintStage = (target: PaintTarget, seen?: ScriptSpan[]) => {
    const extras = { performanceData: stageDirectionData(), ...(seen ? { seen } : {}) };
    if (target.kind === 'range') {
      void handleScriptAssignRange(target.range, CLEAR_ASSIGNMENT, null, showConflict, extras);
      return;
    }
    void handleScriptAssign(target.spanIds, CLEAR_ASSIGNMENT, null, showConflict, extras);
  };

  const handlePaintTarget = (target: PaintTarget, anchor: LineAnchor | null, seen?: ScriptSpan[]) => {
    if (tool === 'voice') paintVoice(target, seen);
    else if (tool === 'stage') paintStage(target, seen);
    else if (tool === 'cue') setCueTarget({ target, anchor, seen: seen ?? latestSpansRef.current ?? [] });
  };

  const openCueFor = (spanId: string, anchor: LineAnchor | null, seen?: ScriptSpan[]) => {
    // Read from the ref: a line that did not redraw still holds an older copy of this.
    setCueTarget({ target: { kind: 'spans', spanIds: [spanId], anchorSpanId: spanId }, anchor, seen: seen ?? latestSpansRef.current ?? [] });
  };

  // Toasts still offering an Undo, with the lines each one covers.
  const cueUndosRef = useRef(new Map<string, { ids: string[]; knownIds: Set<string> }>());
  const targetIds = (target: PaintTarget) => (target.kind === 'range' ? [target.range.start_span_id] : target.spanIds);

  const withdrawCueUndo = (target: PaintTarget) => {
    cueUndosRef.current.forEach(({ ids, knownIds }, key) => {
      // An unknown id is a piece split off since, so it may be the same line.
      if (!targetIds(target).some((id) => ids.includes(id) || !knownIds.has(id))) return;
      dismissToastByKey(key);
      cueUndosRef.current.delete(key);
    });
  };

  // A removal saves at once, so the way back is an Undo. It reads the server's
  // current lines and writes through the same revision check as a paint, so it
  // works after Cast closes and never replaces a newer cue.
  const prepareCueUndo = (target: PaintTarget, seen: ScriptSpan[]) => {
    const before = cuesUnder(target.kind === 'range' ? { range: target.range } : { lineIds: target.spanIds }, seen);
    const ids = before.map((cue) => cue.id);
    const knownIds = new Set(seen.map((span) => span.id));
    const chapter = activeChapterId;

    const key = `cue-undo:${ids.join(',')}`;
    const restore = async (removal: Promise<unknown>) => {
      try {
        await removal;
        // Paints made since are sent first, so this cannot cross them.
        await flushAssignments?.();
        // The cue was already gone when the removal saved (taken off somewhere else).
        if (saved && removed.length === 0) {
          emitToast('Nothing to undo');
          return;
        }
        const { restored, refusal } = await restoreCues(chapter as string, removed, (saved) => markSavedOutside(chapter as string, saved));
        if (restored > 0) await loadChapter('undo-cue-removal');
        if (refusal) emitToast(restored > 0 ? 'Some words were left as they are.' : refusal, undefined, { tone: 'error' });
      } catch (error) {
        console.error('Failed to restore the cue', error);
        emitToast('Could not undo. Try adding the cue again.', undefined, { tone: 'error' });
        // Some lines may already be back.
        await loadChapter('undo-cue-removal');
      }
    };

    let saved = false;
    // What Undo puts back: the cues the save really took away.
    const removed: RemovedCue[] = [];
    return {
      saved: (cues: RemovedCue[]) => { saved = true; removed.push(...cues); },
      offer: (removal: Promise<unknown>) => {
        if (before.length === 0) return;
        cueUndosRef.current.set(key, { ids, knownIds });
        emitToast('Cue removed', { label: 'Undo', onClick: () => void restore(removal) }, { key });
      },
      // With nothing of the removal saved, there is nothing to undo.
      withdraw: () => {
        if (saved) return;
        dismissToastByKey(key);
        cueUndosRef.current.delete(key);
      },
    };
  };

  const saveCue = (performance: PerformanceAnnotation | null) => {
    const current = cueTarget;
    setCueTarget(null);
    if (!current) return;
    const { target, seen } = current;
    const seenById = new Map(seen.map((span) => [span.id, span]));
    if (performance) withdrawCueUndo(target);
    const undo = performance ? null : prepareCueUndo(target, seen);
    const notify = undo ? { onLost: undo.withdraw, onSaved: undo.saved } : {};
    const offer = (removal: Promise<unknown>) => undo?.offer(removal);
    if (target.kind === 'range') {
      const span = seenById.get(target.range.start_span_id);
      if (!span) return;
      offer(handleScriptAssignRange(
        target.range,
        span.character_id ?? CLEAR_ASSIGNMENT,
        span.speaker_profile_name,
        showConflict,
        { performanceData: cueData(span, performance), keepVoice: true, seen, ...notify },
      ));
      return;
    }
    // A cue directs a line; the voice on it stays as it is.
    const entries: ScriptAssignment[] = target.spanIds
      .map((id) => seenById.get(id))
      .filter((span): span is ScriptSpan => Boolean(span))
      .map((span) => ({
        span_ids: [span.id],
        character_id: span.character_id,
        speaker_profile_name: span.speaker_profile_name,
        performance_data: cueData(span, performance),
      }));
    offer(handleScriptAssignEntries(entries, showConflict, { keepVoice: true, seen, ...notify }));
  };

  const matchVoice = (span: ScriptSpan) => {
    setMatchVoiceArmed(false);
    if (span.character_id) {
      setSelectedCharacterId(span.character_id);
      setSelectedProfileName(span.speaker_profile_name);
      const name = characters.find((char) => char.id === span.character_id)?.name ?? 'character';
      setAnnouncement(`Brush set to ${name}`);
    } else {
      setSelectedCharacterId(CLEAR_ASSIGNMENT);
      setSelectedProfileName(null);
      setAnnouncement('Brush set to Narrator');
    }
    setTool('voice');
  };

  // Cast-only keys: S and P load the Stage Direction and Performance Cue
  // brushes; C then a digit loads that cast member (C 0 is the Narrator).
  const pendingCastKeyRef = useRef(false);
  const castShortcutRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  const handleCastShortcut = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (isEditableTarget(event.target) || cueTarget || voiceSheet) return;
    const key = event.key.toUpperCase();
    if (pendingCastKeyRef.current && /^[0-9]$/.test(key)) {
      pendingCastKeyRef.current = false;
      event.preventDefault();
      const index = Number(key);
      if (index === 0) {
        setSelectedCharacterId(CLEAR_ASSIGNMENT);
        setSelectedProfileName(null);
        setTool('voice');
        setAnnouncement('Brush set to Narrator');
        return;
      }
      const used = new Set((spans ?? []).map((span) => span.character_id).filter(Boolean));
      const castInOrder = characters.filter((char) => char.chapter_id === activeChapterId || (!char.chapter_id && used.has(char.id)));
      const char = castInOrder[index - 1];
      if (!char) return;
      setSelectedCharacterId(char.id);
      setSelectedProfileName(null);
      setTool('voice');
      setAnnouncement(`Brush set to ${char.name}`);
      return;
    }
    pendingCastKeyRef.current = key === 'C';
    if (key === 'S') {
      event.preventDefault();
      setTool('stage');
      setAnnouncement('Stage Direction brush loaded');
    } else if (key === 'P') {
      event.preventDefault();
      setTool('cue');
      setAnnouncement('Performance Cue brush loaded');
    } else if (key === 'A' && !voiceSheet) {
      event.preventDefault();
      const row = document.querySelector('[data-testid="cast-row-add-voice"] button');
      const rect = row?.getBoundingClientRect();
      openVoiceSheet('cast', rect ? { top: rect.top, left: rect.left, bottom: rect.bottom } : null);
    }
  };
  useLayoutEffect(() => {
    castShortcutRef.current = handleCastShortcut;
  });
  useEffect(() => {
    const handler = (event: KeyboardEvent) => castShortcutRef.current(event);
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const inChapterIds = useMemo(() => {
    const ids = new Set<string>(extraInChapterIds);
    (scriptViewData?.spans ?? []).forEach((span) => { if (span.character_id) ids.add(span.character_id); });
    characters.forEach((char) => { if (char.chapter_id === activeChapterId) ids.add(char.id); });
    return ids;
  }, [extraInChapterIds, scriptViewData, characters, activeChapterId]);
  const chapterNumberById = useMemo(() => new Map(chapters.map((chapter, index) => [chapter.id, index + 1])), [chapters]);
  const narratorVoiceValue = studio.localVoice || studio.effectiveSelectedVoice || '';
  const narratorProfile = speakerProfiles.find((profile) => profile.name === narratorVoiceValue);

  const armCharacterById = (characterId: string, profileName: string | null, name: string) => {
    setSelectedCharacterId(characterId);
    setSelectedProfileName(profileName);
    setTool('voice');
    setAnnouncement(`Brush set to ${name}`);
  };

  // The sheet opens beside the inspector, not over the row that opened it.
  const openVoiceSheet = (mode: 'cast' | 'narrator', anchor: SheetAnchor | null) => {
    const inspectorLeft = document.querySelector('.cast-inspector')?.getBoundingClientRect().left;
    setVoiceSheet({ mode, anchor: anchor && inspectorLeft ? { ...anchor, left: Math.min(anchor.left, inspectorLeft) } : anchor });
  };

  const addToChapterList = (characterId: string) => {
    setExtraInChapterIds((prev) => new Set(prev).add(characterId));
  };

  const pickBookCharacter = (char: { id: string; name: string; speaker_profile_name: string | null }) => {
    setVoiceSheet(null);
    addToChapterList(char.id);
    armCharacterById(char.id, null, char.name);
  };

  // Promotion waits out the toast so Undo can cancel it: there is no way to
  // move a character back to one chapter once it belongs to the book.
  const pendingPromotionsRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const commitPromotion = useCallback(async (characterId: string) => {
    pendingPromotionsRef.current.delete(characterId);
    try {
      await api.promoteCharacter(characterId);
      await loadChapter('promote-character');
    } catch (error) {
      console.error('Failed to promote character', error);
      emitToast('Could not add the character to the whole book');
    }
  }, [loadChapter]);
  const commitPromotionRef = useRef(commitPromotion);
  useLayoutEffect(() => {
    commitPromotionRef.current = commitPromotion;
  });
  useEffect(() => {
    const pending = pendingPromotionsRef.current;
    return () => {
      // Leaving before the toast ends keeps the promotion the user made.
      pending.forEach((timer, characterId) => {
        clearTimeout(timer);
        void commitPromotionRef.current(characterId);
      });
      pending.clear();
    };
  }, []);

  const promoteWithUndo = (char: { id: string; name: string; speaker_profile_name: string | null }) => {
    setVoiceSheet(null);
    addToChapterList(char.id);
    armCharacterById(char.id, null, char.name);
    const timer = setTimeout(() => void commitPromotion(char.id), TOAST_UNDO_MS);
    pendingPromotionsRef.current.set(char.id, timer);
    emitToast(`${char.name} is now in the whole book`, {
      label: 'Undo',
      onClick: () => {
        clearTimeout(timer);
        pendingPromotionsRef.current.delete(char.id);
        setExtraInChapterIds((prev) => {
          const next = new Set(prev);
          next.delete(char.id);
          return next;
        });
        setSelectedCharacterId(null);
        setSelectedProfileName(null);
        setTool('select');
      },
    });
  };

  const createCharacter = async ({ name, voice, scope }: NewCharacterRequest) => {
    setVoiceSheet(null);
    try {
      const profileName = await ensureProfileForVoice(voice);
      const created = await api.createCharacter(bookId, name, profileName, undefined, nextCharacterColor(characters), scope === 'chapter' ? activeChapterId : null);
      await loadChapter('create-character');
      if (created.character_id) {
        addToChapterList(created.character_id);
        armCharacterById(created.character_id, profileName, name);
      }
    } catch (error) {
      console.error('Failed to add character', error);
      emitToast(error instanceof Error ? error.message : 'Could not add the character');
    }
  };

  const pickNarratorVoice = async (voice: VoiceChoice | null) => {
    setVoiceSheet(null);
    try {
      const profileName = voice ? await ensureProfileForVoice(voice) : '';
      handleVoiceChange(profileName);
    } catch (error) {
      console.error('Failed to set the narrator voice', error);
      emitToast(error instanceof Error ? error.message : 'Could not change the narrator voice');
    }
  };

  const hudMessage = matchVoiceArmed
    ? 'Match Voice · click a line to load its voice'
    : tool === 'stage'
      ? `Stage direction · click ${brushWord}`
      : tool === 'cue'
        ? 'Performance cue · click a line to direct it'
        : tool === 'voice' && selectedCharacterId === CLEAR_ASSIGNMENT
          ? `Painting Narrator · click ${brushWord}`
          : tool === 'voice' && selectedCharacterId
            ? `Painting ${armedCharacter?.name || 'Character'} · click ${brushWord}`
            : null;
  const cueSpan = cueTarget?.seen.find((span) => span.id === cueTarget.target.anchorSpanId);
  const engineFor = (span: ScriptSpan) => engineForSpan(
    span,
    characters,
    speakerProfiles || [],
    selectedChapter?.speaker_profile_name || effectiveProjectVoice || globalDefaultVoice,
    engines || [],
    speakers || [],
  );
  const cueEngine = cueSpan ? engineFor(cueSpan) : null;

  const useRecommendedCueSetting = async () => {
    if (!cueEngine) return;
    try {
      await switchCueSetting(api, cueEngine);
    } finally {
      window.dispatchEvent(new Event(ENGINES_CHANGED_EVENT));
    }
  };

  if (!activeChapterId) {
    return (
      <section className="book-stage-placeholder" data-testid="stage-studio" aria-labelledby="book-stage-studio">
        {/* h2: BookLayout owns the page h1 ("Chapter editor"). */}
        <h2 id="book-stage-studio">Studio</h2>
        <p>Loading chapter...</p>
      </section>
    );
  }

  return (
    <section className="book-stage-studio" data-testid="stage-studio" aria-label="Studio">
      {/* A blocked render is explained by the workspace banner; this note is
          for the book's default voice when this chapter can still render. */}
      {!renderAction.blockedReason && (waitingEngine ? <FirstStartNote engine={waitingEngine} engines={engines} /> : !projectVoiceStatus.enabled && projectVoiceStatus.message && (
        <div className="studio-stage__engine-warning" role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <div>
            <strong>The book&rsquo;s default voice can&rsquo;t render</strong>
            <span>{projectVoiceStatus.message}</span>
          </div>
        </div>
      ))}

      <AnalysisStrip
        hideCaption
        bookId={bookId}
        chapterId={activeChapterId}
        chapter={chapter}
        analysis={analysis}
        analyzing={analyzing}
        segmentsCount={renderGroupCount ?? segments.length}
      />

      <div className="cast-tool__layout">
        <div className="cast-tool__canvas">
          {hudMessage && (
            <PaintingHud
              message={hudMessage}
              color={tool === 'voice' && !matchVoiceArmed ? (armedCharacter?.color || (selectedCharacterId === CLEAR_ASSIGNMENT ? 'var(--text-muted)' : undefined)) : undefined}
            />
          )}
          <div className="sr-only" aria-live="polite">{announcement}</div>

          {scriptViewData ? (
            <ScriptView
              cueIgnoredReason={(span) => cueIgnoredReason(engineFor(span), spanCue(span))}
              data={scriptViewData}
              characters={characters}
              engines={engines}
              speakerProfiles={speakerProfiles}
              fallbackVoiceName={chapter?.speaker_profile_name || effectiveProjectVoice || null}
              onGenerateBatch={renderLines}
              groupNumberForSpan={firstSpanGroupNumber}
              pendingSpanIds={chapterRenderPendingSegmentIds}
              renderingSpanIds={chapterRenderRenderingSegmentIds}
              queuedSpanIds={chapterRenderQueuedSegmentIds}
              preparingSpanIds={chapterRenderPreparingSegmentIds}
              liveDoneSpanIds={chapterRenderDoneSegmentIds}
              renderingBatchProgressById={chapterRenderRenderingBatchProgressById}
              playingSpanId={playingSegmentId}
              playingSpanIds={playingSegmentIds}
              onPlaySpan={(spanId) => playSegment(spanId, playbackQueue)}
              onAssign={(spanIds) => handleScriptAssign(spanIds, selectedCharacterId, selectedProfileName, showConflict)}
              onAssignRange={(range, seen) => {
                if (tool === 'stage') paintStage({ kind: 'range', range, anchorSpanId: range.start_span_id }, seen);
                else paintVoice({ kind: 'range', range, anchorSpanId: range.start_span_id }, seen);
              }}
              onPaintTarget={handlePaintTarget}
              paintArmed={paintArmed && !matchVoiceArmed}
              brushSize={brushSize}
              onMatchVoice={matchVoice}
              matchVoiceArmed={matchVoiceArmed}
              onOpenCue={openCueFor}
              showAnnotations
              keyboardNav
              surface="canvas"
              activeCharacterId={tool === 'voice' ? selectedCharacterId : null}
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              showSafeText={showSafeText}
              onShowSafeTextChange={setShowSafeText}
              showNumbers={showNumbers}
              onShowNumbersChange={setShowNumbers}
              hideToolbarControls
              showStageVoices={false}
            />
          ) : (
            <ScriptViewFallback loading={scriptViewLoading} textContent={chapter?.text_content || ''} />
          )}
        </div>

        <InspectorContent>
        <CastPalette
          characters={characters}
          segments={segments}
          speakers={speakers}
          speakerProfiles={speakerProfiles}
          engines={engines}
          selectedCharacterId={selectedCharacterId}
          setSelectedCharacterId={setSelectedCharacterId}
          selectedProfileName={selectedProfileName}
          setSelectedProfileName={setSelectedProfileName}
          spans={spans}
          tool={tool}
          onToolChange={(next) => {
            setTool(next);
            setMatchVoiceArmed(false);
          }}
          brushSize={brushSize}
          onBrushSizeChange={setBrushSize}
          matchVoiceArmed={matchVoiceArmed}
          onMatchVoiceChange={setMatchVoiceArmed}
          onUpdateCharacterColor={handleUpdateCharacterColor}
          currentChapterId={activeChapterId}
          onOpenAddVoice={(anchor) => openVoiceSheet('cast', anchor)}
          onOpenNarratorVoice={(anchor) => openVoiceSheet('narrator', anchor)}
          extraInChapterIds={extraInChapterIds}
          narratorEngineLabel={narratorProfile ? formatVoiceEngineLabel(getVoiceProfileEngine(narratorProfile) ?? '') : undefined}
          narratorPreviewUrl={narratorProfile?.preview_url ?? null}
          onPromoteCharacter={(characterId) => setConfirmConfig({ title: 'Promote to book cast', message: 'Promote this temp character to the book-wide cast? It will be available in every chapter. This cannot be undone (there is no demote).', confirmText: 'Promote', onConfirm: () => { setConfirmConfig(null); void handlePromoteCharacter(characterId); } })}
          onDeleteCharacter={(characterId) => setConfirmConfig({ title: 'Delete character', message: 'Delete this temp character? Any lines assigned to it will revert to the narrator. This cannot be undone.', confirmText: 'Delete', isDestructive: true, onConfirm: () => { setConfirmConfig(null); void handleDeleteCharacter(characterId); } })}
          localVoice={studio.localVoice}
          availableVoices={availableVoices}
          chapterDefaultVoiceName={chapterDefaultVoiceName}
          layout={compactInspector ? 'chips' : 'list'}
        />
        {/* Live render progress only; Render and Complete live in the status bar. */}
        <div className="cast-tool__render-controls" hidden={compactInspector}>
        <RenderControlsStrip
          progressOnly
          chapter={chapter as any}
          saving={saving}
          hasUnsavedChanges={hasUnsavedChanges}
          submitting={submitting}
          queueLabel={queueButtonLabel}
          queueTitle={queueButtonTitle}
          onQueue={renderChapter}
          onStopAll={handleStopAll}
          onCopyDebugState={handleCopyDebugState}
          onCommitSourceText={handleRequestResyncPreview}
          canCommitSourceText={hasUnsavedChanges}
          onSegmentDisplayProgress={setLiveBarSegmentProgress}
          onProgressBarDebugSnapshot={handleProgressBarDebugSnapshot}
          status={status}
          handoffState={pageHandoff}
        />
        </div>
        </InspectorContent>
      </div>

      {voiceSheet && (
        <AddVoiceSheet
          mode={voiceSheet.mode}
          anchor={voiceSheet.anchor}
          characters={characters}
          inChapterIds={inChapterIds}
          currentChapterId={activeChapterId}
          chapterNumberById={chapterNumberById}
          speakers={speakers}
          speakerProfiles={speakerProfiles}
          engines={engines}
          onPickCharacter={pickBookCharacter}
          onPromote={promoteWithUndo}
          onCreate={(request) => void createCharacter(request)}
          onPickNarratorVoice={(voice) => void pickNarratorVoice(voice)}
          onClose={() => setVoiceSheet(null)}
        />
      )}

      <ConfirmModal
        isOpen={Boolean(confirmConfig)}
        title={confirmConfig?.title || ''}
        message={confirmConfig?.message || ''}
        onConfirm={() => {
          void confirmConfig?.onConfirm();
          setConfirmConfig(null);
        }}
        onCancel={() => setConfirmConfig(null)}
        isDestructive={confirmConfig?.isDestructive}
        isAlert={confirmConfig?.isAlert}
        confirmText={confirmConfig?.confirmText}
        cancelText={confirmConfig?.cancelText}
      />

      <ResyncPreviewModal
        isOpen={isPreviewingResync}
        data={resyncPreviewData}
        loading={isResyncing || (isPreviewingResync && !resyncPreviewData)}
        onConfirm={commitTextAndRender}
        onApply={() => void handleConfirmResync(false)}
        onCancel={() => setIsPreviewingResync(false)}
      />

      {cueTarget && (
        <CueEditor
          key={cueTarget.target.anchorSpanId}
          lineText={cueSpan?.text ?? ''}
          initial={cueSpan ? spanCue(cueSpan) : null}
          engine={cueEngine}
          onUseRecommended={useRecommendedCueSetting}
          onCheckBusy={cueEngine ? () => api.fetchEngineBusy(cueEngine.engine_id) : undefined}
          anchor={cueTarget.anchor}
          onSave={saveCue}
          onCancel={() => setCueTarget(null)}
        />
      )}

      {queueNotice && <QueueNotice message={queueNotice} />}
    </section>
  );
};

/**
 * Cast mode — voice assignment (character swatch selection, span
 * click/drag assign, cast sidebar, analysis strip, render controls).
 * Ported from `StudioStage.tsx`.
 */
export const CastTool: DirectorsTool = {
  id: 'cast',
  label: 'Cast',
  icon: Mic2,
  component: CastToolBody,
  shortcut: 'V',
  demoPlaceholder: false,
};
