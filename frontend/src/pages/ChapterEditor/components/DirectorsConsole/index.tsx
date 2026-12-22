import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpenText, ClipboardList, Download, Puzzle, Radar, SkipBack, SkipForward, Square, X, Zap, CheckCheck } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Job } from '@/types';
import { directorsConsoleTools } from './registry';
import { DirtyGuardProvider } from './DirtyGuardContext';
import { ConfirmModal } from '@/components/overlays/ConfirmModal';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { MobileModeSwitcher } from './MobileModeSwitcher';
import { WorkspaceToolbar } from './WorkspaceToolbar';
import type { ToolbarMenuEntry } from './ToolbarMenu';
import { Inspector } from './Inspector';
import { StatusBar } from './StatusBar';
import { FailedLinesBanner } from './FailedLinesBanner';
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

interface DirectorsConsoleProps {
  /** Tool id to activate initially. Defaults to the first registered tool. */
  initialToolId?: string;
  /** Called when the user switches mode, so the host can remember it. */
  onToolChange?: (toolId: string) => void;
  /** Chapter wayfinding rendered at the toolbar's leading edge. */
  leading?: React.ReactNode;
  /** Lexicon panel content; when given, the overflow menu offers Lexicon. */
  lexicon?: React.ReactNode;
  chapterTitle?: string;
  chapterId?: string;
  onRenameChapter?: (title: string) => Promise<void>;
  wordCount?: number;
  /** Relevant render job for this chapter; drives the On Air indicator. */
  chapterJob?: Job;
  /** The chapter's latest render when it ended in failure; drives guided recovery. */
  failedJob?: Job;
  onOpenEngineSettings?: () => void;
  /** Rendered chapter audio, when there is any; enables toolbar Play. */
  chapterAudioUrl?: string | null;
  /** Fallback for Render chapter when the active tool offers none. */
  onRenderChapter?: () => void;
  onOpenFullReader?: () => void;
}

interface DirtyState {
  isDirty: boolean;
  message?: string;
}

// Only Listen works at phone width (INV-MAP-4: the others are filtered out
// of the data, never just hidden with CSS).
const MOBILE_ELIGIBLE_TOOL_IDS = new Set(['booth']);
const HOME_TOOL_ID = 'cast';
const TOOL_ICONS: Record<string, LucideIcon> = {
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
 * The chapter workspace: one toolbar (wayfinding, mode switch, View, Play,
 * overflow, inspector toggle), a centered reading canvas with the active
 * mode inside it, the inspector on the right, and the status bar below.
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
  failedJob,
  onOpenEngineSettings,
  chapterAudioUrl,
  onRenderChapter,
  onOpenFullReader,
}) => {
  const tools = directorsConsoleTools;
  const isMobile = useMediaQuery('(max-width: 640px)');
  const modeTools = useMemo(() => tools.filter((tool) => (tool.group ?? 'mode') === 'mode'), [tools]);
  const utilityTools = useMemo(() => tools.filter((tool) => tool.group === 'tool'), [tools]);
  const mobileEligibleTools = useMemo(() => tools.filter((tool) => MOBILE_ELIGIBLE_TOOL_IDS.has(tool.id)), [tools]);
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
  const [focusMode, setFocusMode] = useState(false);
  const [inspectorTarget, setInspectorTarget] = useState<HTMLElement | null>(null);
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

  // Crossing into phone width on a desktop-only mode lands on Listen. The
  // guard is bypassed: the old mode's controls are leaving the DOM, so there
  // is nothing left to confirm against.
  useEffect(() => {
    if (!isMobile) return;
    if (MOBILE_ELIGIBLE_TOOL_IDS.has(activeToolId)) return;
    const fallback = mobileEligibleTools[0]?.id;
    if (fallback) setActiveToolId(fallback);
    setDirtyState({ isDirty: false });
    setPendingToolId(null);
  }, [isMobile, activeToolId, mobileEligibleTools]);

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
  }), [viewMode, showSafeText, showNumbers, registerModeExit, inspectorTarget, canvasHudTarget, focusMode]);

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

  const overflowEntries: ToolbarMenuEntry[] = [];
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
  if (actions?.onComplete) {
    overflowEntries.push({ kind: 'item', id: 'complete', label: 'Complete render', icon: CheckCheck, onSelect: () => actions.onComplete?.() });
  }
  if (actions?.onStopRender) {
    overflowEntries.push({ kind: 'item', id: 'stop-render', label: 'Stop rendering', icon: Square, onSelect: () => actions.onStopRender?.() });
  }
  if (overflowEntries.length > 0) overflowEntries.push({ kind: 'separator', id: 'sep-chapter' });
  if (onOpenFullReader) {
    overflowEntries.push({ kind: 'item', id: 'full-reader', label: 'Open full reader', icon: BookOpenText, onSelect: onOpenFullReader });
  }
  if (lexicon) {
    overflowEntries.push({ kind: 'check', id: 'lexicon', label: 'Lexicon', checked: lexiconOpen, onSelect: () => setLexiconOpen((open) => !open) });
  }
  if (!isMobile && utilityTools.length > 0) {
    overflowEntries.push({ kind: 'separator', id: 'sep-tools' }, { kind: 'heading', id: 'tools-heading', label: 'Tools' });
    utilityTools.forEach((tool) => {
      overflowEntries.push({ kind: 'item', id: `tool-${tool.id}`, label: tool.label, icon: TOOL_ICONS[tool.id], onSelect: () => requestSwitch(tool.id) });
    });
  }

  const visibleModes = (isMobile ? [] : modeTools).map((tool) => ({ id: tool.id, label: tool.label, shortcut: tool.shortcut }));
  const inspectorHidden = isMobile || (!lexiconOpen && (!inspectorOpen || focusMode));
  const renderAction = actions?.onRender ?? onRenderChapter;

  const lexiconOverlay = lexicon && lexiconOpen ? (
    <section className="workspace-inspector__section" aria-label="Lexicon">
      <header className="workspace-inspector__header">
        <span>Lexicon</span>
        <button type="button" className="workspace-toolbar__icon-btn" onClick={() => setLexiconOpen(false)} aria-label="Close Lexicon panel">
          <X size={14} aria-hidden="true" />
        </button>
      </header>
      {lexicon}
    </section>
  ) : undefined;

  return (
    <WorkspaceProvider value={bridge}>
      <div className={`workspace${focusMode ? ' workspace--focus' : ''}`} data-testid="directors-console" data-mode={activeTool?.id}>
        <WorkspaceToolbar
          leading={leading}
          chapterTitle={chapterTitle}
          chapterId={chapterId}
          onRenameChapter={onRenameChapter}
          modes={visibleModes}
          activeModeId={activeTool?.id ?? ''}
          onSelectMode={requestSwitch}
          showModeSwitch={!isMobile}
          view={bridge.view}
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
        />

        <div className="workspace__body">
          <div className="workspace-canvas" role="tabpanel" aria-label={activeTool?.label}>
            <div className="workspace-canvas__hud" ref={setCanvasHudTarget} />
            <div className="workspace-canvas__column">
              <DirtyGuardProvider onDirtyChange={handleDirtyChange}>
                {ActiveToolBody ? <ActiveToolBody /> : null}
              </DirtyGuardProvider>
            </div>
          </div>
          <Inspector
            hidden={inspectorHidden}
            slotRef={setInspectorTarget}
            overlay={lexiconOverlay}
            label={lexiconOpen ? 'Lexicon' : `${activeTool?.label ?? ''} inspector`}
          />
        </div>

        <FailedLinesBanner job={failedJob} onSwitchVoice={() => requestSwitch(HOME_TOOL_ID)} onOpenEngineSettings={onOpenEngineSettings} />

        <StatusBar
          words={wordCount}
          lines={status?.lines}
          byNarrator={status?.byNarrator}
          saveState={status?.saveState}
          onAir={<OnAirIndicator job={chapterJob} />}
          onRender={renderAction}
          renderLabel={actions?.renderLabel}
          renderDisabled={actions?.renderDisabled}
        />

        {isMobile && (
          <MobileModeSwitcher
            tools={mobileEligibleTools.map((tool) => ({ id: tool.id, label: tool.label, icon: tool.icon as LucideIcon }))}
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
