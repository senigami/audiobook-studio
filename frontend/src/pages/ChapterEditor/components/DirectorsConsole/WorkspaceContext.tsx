import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * Channels between a tool body and the workspace shell around it.
 *
 * Tool bodies take zero props, so everything a tool needs from the shell
 * (the View menu's settings, the inspector slot) and everything the shell
 * needs from a tool (status-bar numbers, overflow-menu actions, the
 * leave-Cast render flush) travels through this context, the same way
 * DirtyGuardContext carries the unsaved-work flag. Every hook has a safe
 * fallback so a tool still renders on its own in a unit test.
 */

export type ScriptViewMode = 'book' | 'script' | 'stage';
export type WorkspaceSaveState = 'saved' | 'saving' | 'unsaved' | 'error';

export interface WorkspaceView {
  viewMode: ScriptViewMode;
  setViewMode: (mode: ScriptViewMode) => void;
  showSafeText: boolean;
  setShowSafeText: (value: boolean) => void;
  showNumbers: boolean;
  setShowNumbers: (value: boolean) => void;
}

/** Numbers the active tool knows and the status bar shows. */
export interface WorkspaceStatusReport {
  lines?: number;
  /** Lines with no character, read by the Narrator (the book default). */
  byNarrator?: number;
  /** Null while it is not known yet, which shows nothing. */
  saveState?: WorkspaceSaveState | null;
}

/** Commands the active tool offers to the toolbar's overflow menu and status bar. */
export interface WorkspaceActions {
  onExport?: (format: 'wav' | 'mp3') => void;
  exportingFormat?: 'wav' | 'mp3' | null;
  onSaveAndPrev?: () => void;
  onSaveAndNext?: () => void;
  onCommitText?: () => void;
  onRender?: () => void;
  /** Render only what is still missing in a partly rendered chapter. */
  onComplete?: () => void;
  /** Render only the lines edited since a finished render, keeping the rest. */
  onRenderChanges?: () => void;
  renderLabel?: string;
  renderDisabled?: boolean;
  /** The chapter's render is up to date; a mode that reports this overrides the host. */
  renderUpToDate?: boolean;
  /** Why Render chapter cannot run (engines off, voice unavailable); shown in a banner. */
  renderBlockedReason?: string;
  onStopRender?: () => void;
}

export type ModeExitHandler = () => void;

export interface WorkspaceBridge {
  view: WorkspaceView;
  reportStatus: (report: WorkspaceStatusReport | null) => void;
  reportActions: (actions: WorkspaceActions | null) => void;
  registerModeExit: (handler: ModeExitHandler | null) => void;
  inspectorTarget: HTMLElement | null;
  canvasHudTarget: HTMLElement | null;
  focusMode: boolean;
  setFocusMode: (value: boolean) => void;
  /** Phone width with the inspector sheet collapsed: tools show their compact form (Cast's voice chips). */
  compactInspector: boolean;
  /** Switch to another mode by tool id, through the same unsaved-changes guard as the mode switch (#618). */
  switchMode?: (toolId: string) => void;
}

const WorkspaceContext = createContext<WorkspaceBridge | null>(null);

export const WorkspaceProvider: React.FC<{ value: WorkspaceBridge; children: React.ReactNode }> = ({ value, children }) => (
  <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
);

export function useWorkspaceBridge(): WorkspaceBridge | null {
  return useContext(WorkspaceContext);
}

/** True when the active tool should show its compact inspector (phone, sheet collapsed). */
export function useCompactInspector(): boolean {
  return useContext(WorkspaceContext)?.compactInspector ?? false;
}

/** View settings from the More menu's View section; local state outside a workspace. */
export function useWorkspaceView(): WorkspaceView {
  const bridge = useContext(WorkspaceContext);
  const [viewMode, setViewMode] = useState<ScriptViewMode>('book');
  const [showSafeText, setShowSafeText] = useState(false);
  const [showNumbers, setShowNumbers] = useState(false);
  if (bridge) return bridge.view;
  return { viewMode, setViewMode, showSafeText, setShowSafeText, showNumbers, setShowNumbers };
}

/** Publishes this tool's status-bar numbers; cleared when the tool unmounts. */
export function useWorkspaceStatus(report: WorkspaceStatusReport): void {
  const bridge = useContext(WorkspaceContext);
  const reportStatus = bridge?.reportStatus;
  const { lines, byNarrator, saveState } = report;
  useEffect(() => {
    reportStatus?.({ lines, byNarrator, saveState });
  }, [reportStatus, lines, byNarrator, saveState]);
  useEffect(() => () => reportStatus?.(null), [reportStatus]);
}

/**
 * Publishes this tool's commands. Handlers are read through a ref at call
 * time, so a new closure every render does not re-render the shell; only the
 * shape (which commands exist, labels, disabled flags) is compared.
 */
export function useWorkspaceActions(actions: WorkspaceActions): void {
  const bridge = useContext(WorkspaceContext);
  const reportActions = bridge?.reportActions;
  const latest = useRef(actions);
  useLayoutEffect(() => {
    latest.current = actions;
  });

  const shape = [
    Boolean(actions.onExport),
    actions.exportingFormat ?? null,
    Boolean(actions.onSaveAndPrev),
    Boolean(actions.onSaveAndNext),
    Boolean(actions.onCommitText),
    Boolean(actions.onRender),
    Boolean(actions.onComplete),
    Boolean(actions.onRenderChanges),
    actions.renderLabel ?? null,
    Boolean(actions.renderDisabled),
    actions.renderUpToDate ?? null,
    actions.renderBlockedReason ?? null,
    Boolean(actions.onStopRender),
  ].join('|');

  useEffect(() => {
    if (!reportActions) return;
    const current = latest.current;
    const call = <K extends keyof WorkspaceActions>(key: K) =>
      current[key] ? (...args: unknown[]) => (latest.current[key] as ((...a: unknown[]) => void) | undefined)?.(...args) : undefined;
    reportActions({
      onExport: call('onExport') as WorkspaceActions['onExport'],
      exportingFormat: current.exportingFormat ?? null,
      onSaveAndPrev: call('onSaveAndPrev') as WorkspaceActions['onSaveAndPrev'],
      onSaveAndNext: call('onSaveAndNext') as WorkspaceActions['onSaveAndNext'],
      onCommitText: call('onCommitText') as WorkspaceActions['onCommitText'],
      onRender: call('onRender') as WorkspaceActions['onRender'],
      onComplete: call('onComplete') as WorkspaceActions['onComplete'],
      onRenderChanges: call('onRenderChanges') as WorkspaceActions['onRenderChanges'],
      renderLabel: current.renderLabel,
      renderDisabled: current.renderDisabled,
      renderUpToDate: current.renderUpToDate,
      renderBlockedReason: current.renderBlockedReason,
      onStopRender: call('onStopRender') as WorkspaceActions['onStopRender'],
    });
    // shape captures every field that changes what the shell shows
  }, [reportActions, shape]);
  useEffect(() => () => reportActions?.(null), [reportActions]);
}

/**
 * Registers what to do when the user leaves this mode. The latest closure is
 * always the one called. Cast uses it to queue a render of what it painted.
 */
export function useModeExit(handler: ModeExitHandler): void {
  const bridge = useContext(WorkspaceContext);
  const registerModeExit = bridge?.registerModeExit;
  const latest = useRef(handler);
  useLayoutEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    if (!registerModeExit) return;
    registerModeExit(() => latest.current());
    return () => registerModeExit(null);
  }, [registerModeExit]);
}

/**
 * The inspector slot: whatever the active tool renders here appears in the
 * right-hand inspector column. Outside a workspace it renders inline so a
 * tool keeps working in isolation.
 */
export const InspectorContent: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const bridge = useContext(WorkspaceContext);
  if (!bridge) return <>{children}</>;
  if (!bridge.inspectorTarget) return null;
  return createPortal(children, bridge.inspectorTarget);
};

/** Slot for a floating capsule at the top of the canvas (the painting HUD). */
export const CanvasHudContent: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const bridge = useContext(WorkspaceContext);
  if (!bridge) return <>{children}</>;
  if (!bridge.canvasHudTarget) return null;
  return createPortal(children, bridge.canvasHudTarget);
};
