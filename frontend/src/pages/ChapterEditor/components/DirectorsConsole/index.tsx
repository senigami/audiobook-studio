import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { abandonUnsent } from '@/pages/Book/lib/unsentText';
import { setOpenChapter } from '@/utils/paintsLeftSaving';
import { AudioLines, BookOpenText, ClipboardList, Download, Play, Puzzle, Radar, SkipBack, SkipForward, Square, X, Zap, CheckCheck } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Job } from '@/types';
import { directorsConsoleTools } from './registry';
import { LexiconPrefillContext, type LexiconPrefill } from '@/pages/Book/components/lexiconPrefill';
import { DirtyGuardProvider } from './DirtyGuardContext';
import { ConfirmModal } from '@/components/overlays/ConfirmModal';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { MobileModeSwitcher } from './MobileModeSwitcher';
import { WorkspaceToolbar, type ToolbarLeading } from './WorkspaceToolbar';
import type { ToolbarMenuEntry } from './ToolbarMenu';
import { Inspector } from './Inspector';
import { StatusBar } from './StatusBar';
import { FailedLinesBanner } from './FailedLinesBanner';
import { RenderBlockedBanner } from './RenderBlockedBanner';
import { FirstStartNote } from '@/components/FirstStartNote';
import type { TtsEngine } from '@/types';
import { OnAirIndicator } from '../AmbientStatus';
import {
  WorkspaceProvider,
  type ModeExitHandler,
  type ScriptViewMode,
  type WorkspaceActions,
  type WorkspaceBridge,
  type WorkspaceStatusReport,
} from './WorkspaceContext';
import { loadAndPlay, pause, play, usePlayerBus } from '@/store/playerBus';
import { requestRailAutoCollapse } from '@/utils/railState';
import { useDevMode } from '@/utils/devMode';
import { ToolbarPortal } from '@/app/layout/ToolbarActions';

interface DirectorsConsoleProps {
  /** Tool id to activate initially. Defaults to the first registered tool. */
  initialToolId?: string;
  /** Called when the user switches mode, so the host can remember it. */
  onToolChange?: (toolId: string) => void;
  /** Chapter wayfinding rendered at the toolbar's leading edge; a function receives the rename starter. */
  leading?: ToolbarLeading;
  /** Pronunciation (lexicon) panel content; when given, the More menu offers Pronunciation. */
  lexicon?: React.ReactNode;
  chapterTitle?: string;
  chapterId?: string;
  onRenameChapter?: (title: string) => Promise<void>;
  wordCount?: number;
  /** Relevant render job for this chapter; drives the On Air indicator. */
  chapterJob?: Job;
  /** The chapter's latest render when it ended in failure; drives guided recovery. */
  /** Why this chapter's failed lines failed. */
  failedReasons?: Record<string, string | undefined>;
  /** Changes when the failed lines may have. */
  failedRefreshKey?: string;
  /** A render of this chapter is queued or running. */
  renderActive?: boolean;
  onOpenEngineSettings?: () => void;
  /** Rendered chapter audio, when there is any; enables toolbar Play. */
  chapterAudioUrl?: string | null;
  /** Fallback for Render chapter when the active tool offers none. */
  onRenderChapter?: () => void;
  /** The fallback's label, from the chapter's render state (#608); the active tool's own label wins. */
  renderLabel?: string;
  /** The chapter's render is up to date (the active tool's own answer wins). */
  renderUpToDate?: boolean;
  /**
   * Why the chapter cannot render, when the host already knows (engines off,
   * book voice unavailable). The active tool's own reason wins.
   */
  renderBlockedReason?: string;
  /** The engine whose first check is why the chapter's voice can't render. */
  blockedEngine?: TtsEngine | null;
  /** Every engine, so a failed first check says whether other voices still speak. */
  engines?: TtsEngine[];
  onOpenFullReader?: () => void;
}

interface DirtyState {
  isDirty: boolean;
  message?: string;
}

const HOME_TOOL_ID = 'cast';
// A word or a short name; longer selections are not pronunciation fixes.
const MAX_FIX_WORD_CHARS = 40;
const TOOL_ICONS: Record<string, LucideIcon> = {
  audition: AudioLines,
  'casting-call': Radar,
  'script-supervisor': ClipboardList,
  plugin: Puzzle,
};

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean(target.closest('[role="dialog"], [role="menu"], [role="listbox"]'));
}

/**
 * The chapter workspace (M3): one toolbar, which is the window toolbar
 * (title with its chapter menu, mode switch, Play, one More menu, inspector
 * toggle), a banner when Render chapter is blocked, a centered reading canvas
 * with the active mode inside it, the full-height inspector on the right,
 * and the status bar below. At phone width the modes move to a bottom bar,
 * the inspector becomes a sheet above it, and Render chapter moves into More.
 *
 * Modes report up through WorkspaceContext (status numbers, overflow
 * commands, inspector content, a leave-mode hook) and DirtyGuardContext
 * (unsaved work), so tool bodies stay zero-prop.
 */
export const DirectorsConsole: React.FC<DirectorsConsoleProps> = ({
  initialToolId,
  onToolChange,
  leading,
  lexicon,
  chapterTitle = '',
  chapterId,
  onRenameChapter,
  wordCount,
  chapterJob,
  failedReasons,
  failedRefreshKey,
  renderActive,
  onOpenEngineSettings,
  chapterAudioUrl,
  onRenderChapter,
  renderLabel: hostRenderLabel,
  renderUpToDate: hostUpToDate,
  renderBlockedReason: hostBlockedReason,
  blockedEngine,
  engines,
  onOpenFullReader,
}) => {
  const devMode = useDevMode();
  useEffect(() => {
    setOpenChapter(chapterId ?? null);
    return () => setOpenChapter(null);
  }, [chapterId]);
  // Placeholder tools (Script Supervisor, Plugin) do nothing
  // yet, so they exist only in developer mode (the devMode convention).
  const tools = useMemo(
    () => directorsConsoleTools.filter((tool) => devMode || !tool.demoPlaceholder),
    [devMode],
  );
  const isMobile = useMediaQuery('(max-width: 640px)');
  const modeTools = useMemo(() => tools.filter((tool) => (tool.group ?? 'mode') === 'mode'), [tools]);
  const utilityTools = useMemo(() => tools.filter((tool) => tool.group === 'tool'), [tools]);
  const initialIndex = Math.max(0, tools.findIndex((tool) => tool.id === initialToolId));
  const [activeToolId, setActiveToolId] = useState<string>(tools[initialIndex]?.id ?? tools[0]?.id);

  const [dirty, setDirtyState] = useState<DirtyState>({ isDirty: false });
  const [pendingToolId, setPendingToolId] = useState<string | null>(null);
  const handleDirtyChange = useCallback((isDirty: boolean, message?: string) => {
    setDirtyState({ isDirty, message });
  }, []);

  const [viewMode, setViewMode] = useState<ScriptViewMode>('book');
  const [showSafeText, setShowSafeText] = useState(false);
  const [showNumbers, setShowNumbers] = useState(false);
  const [status, setStatus] = useState<WorkspaceStatusReport | null>(null);
  const [actions, setActions] = useState<WorkspaceActions | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [lexiconOpen, setLexiconOpen] = useState(false);
  const [selectedWord, setSelectedWord] = useState('');
  const [lexiconPrefill, setLexiconPrefill] = useState<LexiconPrefill | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const [inspectorTarget, setInspectorTarget] = useState<HTMLElement | null>(null);
  const [canvas, setCanvas] = useState<HTMLElement | null>(null);
  const [canvasHudTarget, setCanvasHudTarget] = useState<HTMLElement | null>(null);
  // A mutable box, not state: registering a handler must not re-render.
  const [modeExitBox] = useState<{ handler: ModeExitHandler | null }>(() => ({ handler: null }));
  const registerModeExit = useCallback((handler: ModeExitHandler | null) => {
    modeExitBox.handler = handler;
  }, [modeExitBox]);

  const activeTool = tools.find((tool) => tool.id === activeToolId) ?? tools[0];
  const ActiveToolBody = activeTool?.component;

  const commitSwitch = useCallback((toolId: string) => {
    // Leaving a mode runs its exit hook (Cast queues a render of what was
    // painted). It is not awaited: the switch never waits on the render call
    // or on any dialog that call might raise.
    const exit = modeExitBox.handler;
    try {
      exit?.();
      tools.find((tool) => tool.id === activeToolId)?.onModeExit?.();
      tools.find((tool) => tool.id === toolId)?.onModeEnter?.();
    } catch (error) {
      console.error('Mode change hook failed', error);
    }
    setFocusMode(false);
    setActiveToolId(toolId);
    onToolChange?.(toolId);
  }, [activeToolId, modeExitBox, onToolChange, tools]);

  const requestSwitch = useCallback((toolId: string) => {
    if (toolId === activeToolId) return;
    if (dirty.isDirty) {
      setPendingToolId(toolId);
      return;
    }
    commitSwitch(toolId);
  }, [activeToolId, commitSwitch, dirty.isDirty]);

  const handleConfirmSwitch = () => {
    if (pendingToolId) {
      if (chapterId) abandonUnsent(chapterId);
      setDirtyState({ isDirty: false });
      commitSwitch(pendingToolId);
    }
    setPendingToolId(null);
  };

  // V / R / E / W switch modes and Esc returns to Cast. Typing in a field,
  // an open menu or a dialog keeps its keys.
  useEffect(() => {
    if (isMobile) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (pendingToolId) return;
      if (isEditableTarget(event.target)) return;
      if (event.key === 'Escape') {
        if (modeTools.some((tool) => tool.id === HOME_TOOL_ID)) requestSwitch(HOME_TOOL_ID);
        return;
      }
      const key = event.key.toUpperCase();
      const target = modeTools.find((tool) => tool.shortcut?.toUpperCase() === key);
      if (target) {
        event.preventDefault();
        requestSwitch(target.id);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMobile, modeTools, pendingToolId, requestSwitch]);

  // Every mode works at phone width (M3: a bottom mode bar). A utility tool
  // not built for it has no place there, so phone width (or developer mode
  // turning off) lands on Cast. The guard is bypassed: that tool's controls are leaving.
  useEffect(() => {
    const isUtility = !modeTools.some((tool) => tool.id === activeToolId);
    if (!isUtility || tools.some((tool) => tool.id === activeToolId && (!isMobile || tool.phone))) return;
    const fallback = modeTools.find((tool) => tool.id === HOME_TOOL_ID)?.id ?? modeTools[0]?.id;
    if (fallback) setActiveToolId(fallback);
    setDirtyState({ isDirty: false });
    setPendingToolId(null);
  }, [isMobile, activeToolId, modeTools, tools]);

  // The inspector is a sheet at phone width; it starts collapsed and
  // collapses again on a mode change.
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [failedShown, setFailedShown] = useState(false);
  useEffect(() => { setSheetExpanded(false); }, [activeToolId]);

  useEffect(() => {
    if (!focusMode) return;
    return requestRailAutoCollapse();
  }, [focusMode]);

  const bridge = useMemo<WorkspaceBridge>(() => ({
    view: { viewMode, setViewMode, showSafeText, setShowSafeText, showNumbers, setShowNumbers },
    reportStatus: setStatus,
    reportActions: setActions,
    registerModeExit,
    inspectorTarget,
    canvasHudTarget,
    focusMode,
    setFocusMode,
    compactInspector: isMobile && !sheetExpanded,
    switchMode: requestSwitch,
  }), [viewMode, showSafeText, showNumbers, registerModeExit, inspectorTarget, canvasHudTarget, focusMode, isMobile, sheetExpanded, requestSwitch]);

  const playerBus = usePlayerBus();
  const isThisChapterLoaded = Boolean(chapterAudioUrl) && playerBus.audioUrl === chapterAudioUrl;
  const isPlaying = isThisChapterLoaded && playerBus.playing;
  const handleTogglePlay = () => {
    if (!chapterAudioUrl) return;
    if (isThisChapterLoaded) {
      if (playerBus.playing) pause();
      else play();
      return;
    }
    loadAndPlay({ scope: 'chapter', title: chapterTitle, audioUrl: chapterAudioUrl, autoplay: true });
  };

  const renderAction = actions?.onRender ?? onRenderChapter;
  // The active tool's reason wins; the host's applies to tools that report none.
  const blockedReason = actions ? (actions.renderBlockedReason ?? (actions.onRender ? undefined : hostBlockedReason)) : hostBlockedReason;
  const renderLabel = actions?.renderLabel ?? (actions?.onRender ? undefined : hostRenderLabel) ?? 'Render chapter';
  const renderDisabled = Boolean(actions?.renderDisabled) || Boolean(blockedReason);
  // "Complete render" always has something left to do.
  const renderQuiet = Boolean(actions?.renderUpToDate ?? hostUpToDate) && renderLabel !== 'Complete render';

  const overflowEntries: ToolbarMenuEntry[] = [];
  // At phone width there is no status bar; Render chapter lives here.
  if (isMobile) {
    overflowEntries.push({ kind: 'item', id: 'render', label: renderLabel, icon: Play, disabled: !renderAction || renderDisabled, onSelect: () => renderAction?.() });
  }
  if (actions?.onExport) {
    const busy = Boolean(actions.exportingFormat);
    overflowEntries.push(
      { kind: 'item', id: 'export-wav', label: actions.exportingFormat === 'wav' ? 'Exporting WAV…' : 'Export WAV', icon: Download, disabled: busy, onSelect: () => actions.onExport?.('wav') },
      { kind: 'item', id: 'export-mp3', label: actions.exportingFormat === 'mp3' ? 'Exporting MP3…' : 'Export MP3', icon: Download, disabled: busy, onSelect: () => actions.onExport?.('mp3') },
    );
  }
  if (actions?.onSaveAndPrev || actions?.onSaveAndNext) {
    overflowEntries.push(
      { kind: 'item', id: 'save-prev', label: 'Save and previous', icon: SkipBack, disabled: !actions.onSaveAndPrev, onSelect: () => actions.onSaveAndPrev?.() },
      { kind: 'item', id: 'save-next', label: 'Save and next', icon: SkipForward, disabled: !actions.onSaveAndNext, onSelect: () => actions.onSaveAndNext?.() },
    );
  }
  if (actions?.onCommitText) {
    overflowEntries.push({ kind: 'item', id: 'commit-text', label: 'Commit text changes', icon: Zap, onSelect: () => actions.onCommitText?.() });
  }
  // On a phone the Render entry above already reads "Complete render" then.
  if (actions?.onComplete && !(isMobile && renderLabel === 'Complete render')) {
    overflowEntries.push({ kind: 'item', id: 'complete', label: 'Complete render', icon: CheckCheck, onSelect: () => actions.onComplete?.() });
  }
  if (actions?.onRenderChanges) {
    overflowEntries.push({ kind: 'item', id: 'render-changes', label: 'Render changes', icon: Play, disabled: renderDisabled, onSelect: () => actions.onRenderChanges?.() });
  }
  if (actions?.onStopRender) {
    overflowEntries.push({ kind: 'item', id: 'stop-render', label: 'Stop rendering', icon: Square, onSelect: () => actions.onStopRender?.() });
  }
  if (overflowEntries.length > 0) overflowEntries.push({ kind: 'separator', id: 'sep-chapter' });
  // View: how Cast shows the text (the toolbar has no separate View button).
  // Only Cast reads it, so the other modes leave it out.
  if (activeToolId === HOME_TOOL_ID) overflowEntries.push(
    { kind: 'heading', id: 'view-heading', label: 'View' },
    { kind: 'check', id: 'view-book', role: 'menuitemradio', label: 'Book', checked: viewMode === 'book', onSelect: () => setViewMode('book') },
    { kind: 'check', id: 'view-script', role: 'menuitemradio', label: 'Screenplay', checked: viewMode === 'script', onSelect: () => setViewMode('script') },
    { kind: 'check', id: 'view-stage', role: 'menuitemradio', label: 'Stage', checked: viewMode === 'stage', onSelect: () => setViewMode('stage') },
    { kind: 'check', id: 'view-safe', label: 'Safe text', checked: showSafeText, onSelect: () => setShowSafeText((value) => !value) },
    { kind: 'check', id: 'view-numbers', label: 'Section numbers', checked: showNumbers, onSelect: () => setShowNumbers((value) => !value) },
    { kind: 'separator', id: 'sep-view' },
  );
  if (onOpenFullReader) {
    overflowEntries.push({ kind: 'item', id: 'full-reader', label: 'Open full reader', icon: BookOpenText, onSelect: onOpenFullReader });
  }
  if (lexicon && selectedWord) {
    overflowEntries.push({
      kind: 'item',
      id: 'fix-pronunciation',
      label: `Fix pronunciation of "${selectedWord}"`,
      onSelect: () => {
        setLexiconPrefill((current) => ({ word: selectedWord, nonce: (current?.nonce ?? 0) + 1 }));
        setLexiconOpen(true);
      },
    });
  }
  if (lexicon) {
    overflowEntries.push({ kind: 'check', id: 'lexicon', label: 'Pronunciation', checked: lexiconOpen, onSelect: () => setLexiconOpen((open) => !open) });
  }
  const offeredTools = utilityTools.filter((tool) => !isMobile || tool.phone);
  if (offeredTools.length > 0) {
    overflowEntries.push({ kind: 'separator', id: 'sep-tools' }, { kind: 'heading', id: 'tools-heading', label: 'Tools' });
    offeredTools.forEach((tool) => {
      overflowEntries.push({ kind: 'item', id: `tool-${tool.id}`, label: tool.label, icon: TOOL_ICONS[tool.id], onSelect: () => requestSwitch(tool.id) });
    });
  }
  while (overflowEntries[overflowEntries.length - 1]?.kind === 'separator') overflowEntries.pop();

  const visibleModes = modeTools.map((tool) => ({ id: tool.id, label: tool.label, shortcut: tool.shortcut }));
  // The words last selected in the chapter text, for "Fix pronunciation". A
  // selection that moves out of the text (into a menu, say) keeps the last one.
  useEffect(() => {
    if (!canvas || !lexicon) return undefined;
    const read = () => {
      const active = document.activeElement;
      let text: string | null = null;
      if ((active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) && canvas.contains(active)) {
        text = active.value.slice(active.selectionStart ?? 0, active.selectionEnd ?? 0);
      } else {
        const selection = document.getSelection();
        if (selection?.anchorNode && canvas.contains(selection.anchorNode)) text = selection.toString();
      }
      if (text === null) return;
      const words = text.trim();
      setSelectedWord(words && words.length <= MAX_FIX_WORD_CHARS && !/[\r\n]/.test(words) ? words : '');
    };
    document.addEventListener('selectionchange', read);
    return () => document.removeEventListener('selectionchange', read);
  }, [canvas, lexicon]);

  const inspectorHidden = isMobile
    ? focusMode && !lexiconOpen
    : !lexiconOpen && (!inspectorOpen || focusMode);

  const lexiconOverlay = lexicon && lexiconOpen ? (
    <section className="workspace-inspector__section" aria-label="Pronunciation">
      <header className="workspace-inspector__header">
        <span>Pronunciation</span>
        <button type="button" className="workspace-toolbar__icon-btn" onClick={() => setLexiconOpen(false)} aria-label="Close Pronunciation panel">
          <X size={14} aria-hidden="true" />
        </button>
      </header>
      <LexiconPrefillContext.Provider value={lexiconPrefill}>{lexicon}</LexiconPrefillContext.Provider>
    </section>
  ) : undefined;

  const failedBanner = chapterId && (
    <FailedLinesBanner
      chapterId={chapterId}
      reasons={failedReasons}
      refreshKey={failedRefreshKey}
      renderActive={renderActive}
      onSwitchVoice={() => requestSwitch(HOME_TOOL_ID)}
      onOpenEngineSettings={onOpenEngineSettings}
      onShownChange={setFailedShown}
    />
  );

  return (
    <WorkspaceProvider value={bridge}>
      <div className={`workspace${focusMode ? ' workspace--focus' : ''}${isMobile ? ' workspace--phone' : ''}`} data-testid="directors-console" data-mode={activeTool?.id}>
        <ToolbarPortal>
          <WorkspaceToolbar
            leading={leading}
            chapterTitle={chapterTitle}
            chapterId={chapterId}
            onRenameChapter={onRenameChapter}
            modes={visibleModes}
            activeModeId={activeTool?.id ?? ''}
            onSelectMode={requestSwitch}
            showModeSwitch={!isMobile}
            canPlay={Boolean(chapterAudioUrl)}
            isPlaying={isPlaying}
            onTogglePlay={handleTogglePlay}
            overflowEntries={overflowEntries}
            inspectorOpen={!inspectorHidden}
            onToggleInspector={() => {
              if (inspectorHidden) {
                setInspectorOpen(true);
                setFocusMode(false);
              } else {
                setLexiconOpen(false);
                setInspectorOpen(false);
              }
            }}
            showDesktopControls={!isMobile}
            canvas={canvas}
          />
        </ToolbarPortal>

        {blockedReason && blockedEngine
          ? <div className="workspace__first-start"><FirstStartNote engine={blockedEngine} engines={engines} /></div>
          : <RenderBlockedBanner reason={blockedReason} onOpenEngines={onOpenEngineSettings} />}

        <div className="workspace__body">
          <div className="workspace-canvas" ref={setCanvas} role="tabpanel" aria-label={activeTool?.label}>
            <div className="workspace-canvas__hud" ref={setCanvasHudTarget} />
            <div className="workspace-canvas__column">
              <DirtyGuardProvider onDirtyChange={handleDirtyChange}>
                {ActiveToolBody ? <ActiveToolBody /> : null}
              </DirtyGuardProvider>
            </div>
          </div>
          {/* On a phone the failed bar and the tools sheet stick as one stack. */}
          <div className="workspace-dock">
            {isMobile && failedBanner}
            <Inspector
              hidden={inspectorHidden}
              slotRef={setInspectorTarget}
              overlay={lexiconOverlay}
              label={lexiconOpen ? 'Pronunciation' : `${activeTool?.label ?? ''} inspector`}
              presentation={isMobile ? 'sheet' : 'column'}
              expanded={sheetExpanded || Boolean(lexiconOverlay)}
              onExpandedChange={(next) => {
                // Pronunciation holds the sheet open; collapsing it closes the panel.
                if (!next && lexiconOverlay) setLexiconOpen(false);
                setSheetExpanded(next);
              }}
            />
          </div>
        </div>

        <div className="workspace-foot">
          {!isMobile && failedBanner}
          {!isMobile && (
            <StatusBar
              words={wordCount}
              lines={status?.lines}
              byNarrator={status?.byNarrator}
              saveState={status?.saveState === undefined ? (dirty.isDirty ? 'unsaved' : undefined) : status.saveState}
              onAir={<OnAirIndicator job={chapterJob} />}
              onRender={renderAction}
              renderLabel={renderLabel}
              renderDisabled={renderDisabled}
              renderQuiet={renderQuiet}
              renderSecondary={failedShown}
            />
          )}
        </div>

        {isMobile && (
          <div className="workspace-phone-status"><OnAirIndicator job={chapterJob} /></div>
        )}

        {isMobile && (
          <MobileModeSwitcher
            tools={modeTools.map((tool) => ({ id: tool.id, label: tool.label, icon: tool.icon as LucideIcon }))}
            activeToolId={activeToolId}
            onSelect={requestSwitch}
          />
        )}

        <ConfirmModal
          isOpen={pendingToolId !== null}
          title="Unsaved changes"
          message={`You have unsaved changes in ${activeTool?.label ?? 'this mode'}${dirty.message ? ` (${dirty.message})` : ''}. Switch anyway? Your changes will be lost.`}
          onConfirm={handleConfirmSwitch}
          onCancel={() => setPendingToolId(null)}
          confirmText="Switch anyway"
          cancelText="Stay"
          isDestructive
        />
      </div>
    </WorkspaceProvider>
  );
};
