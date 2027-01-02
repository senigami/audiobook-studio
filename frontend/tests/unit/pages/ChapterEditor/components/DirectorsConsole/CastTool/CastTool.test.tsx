import { cuesUnder } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/cueUndo';
import { api } from '@/api';
import type React from 'react';
import { Fragment, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { render, screen, waitFor, fireEvent, act, within, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import {
  WorkspaceProvider,
  type ModeExitHandler,
  type ScriptViewMode,
  type WorkspaceActions,
  type WorkspaceBridge,
  type WorkspaceStatusReport,
} from '@/pages/ChapterEditor/components/DirectorsConsole/WorkspaceContext';
import { CastTool } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import { useStudioChapter } from '@/pages/Book/studio/useStudioChapter';

// Ported from frontend/tests/unit/pages/Book/StudioStage.test.tsx — CastTool's
// body is a faithful port of StudioStage.tsx.
// This file exercises the same behavior through the zero-prop DirectorsTool
// contract (CastTool.component) instead of the old direct export.

vi.mock('@/pages/Book/BookDataContext', () => ({
  useBookDataContext: vi.fn(),
}));

vi.mock('@/pages/Book/studio/useStudioChapter', () => ({
  useStudioChapter: vi.fn(),
}));

vi.mock('@/pages/Book/studio/AnalysisStrip', () => ({
  AnalysisStrip: ({ bookId, chapterId, analysis, analyzing }: any) => (
    <div
      data-testid="analysis-strip"
      data-book-id={bookId}
      data-chapter-id={chapterId}
      data-has-analysis={String(Boolean(analysis))}
      data-analyzing={String(Boolean(analyzing))}
    />
  ),
}));

vi.mock('@/pages/Book/studio/CastPalette', () => ({
  CLEAR_ASSIGNMENT: 'CLEAR_ASSIGNMENT',
  CastPalette: ({ selectedCharacterId, setSelectedCharacterId, setSelectedProfileName, tool, onToolChange, onBrushSizeChange, onOpenAddVoice }: any) => (
    <div data-testid="cast-palette" data-tool={tool}>
      <button
        type="button"
        data-testid="arm-char-1"
        onClick={() => {
          setSelectedCharacterId('char-1');
          setSelectedProfileName('Profile 1');
          onToolChange?.('voice');
        }}
      >
        {selectedCharacterId || 'none'}
      </button>
      <button type="button" data-testid="tool-stage" onClick={() => onToolChange?.('stage')}>stage</button>
      <button type="button" data-testid="brush-paragraph" onClick={() => onBrushSizeChange?.('paragraph')}>paragraph</button>
      <button type="button" data-testid="open-add-voice" onClick={() => onOpenAddVoice?.({ top: 0, left: 0, bottom: 0 })}>add</button>
    </div>
  ),
}));

const toasts: Array<{ message: string; action?: { label: string; onClick: () => void } }> = [];
const dismissed: string[] = [];
vi.mock('@/utils/toast', () => ({
  TOAST_UNDO_MS: 10000,
  emitToast: (message: string, action?: { label: string; onClick: () => void }) => { toasts.push({ message, action }); },
  dismissToastByKey: (key: string) => { dismissed.push(key); },
}));

vi.mock('@/api', () => ({
  api: {
    createCharacter: vi.fn().mockResolvedValue({ status: 'ok', character_id: 'new-char' }),
    promoteCharacter: vi.fn().mockResolvedValue({ status: 'ok' }),
    fetchScriptView: vi.fn(),
    saveScriptAssignments: vi.fn().mockResolvedValue({}),
    fetchEngineVoices: vi.fn().mockResolvedValue({ voices: [] }),
  },
}));

vi.mock('@/pages/Book/studio/RenderControlsStrip', () => ({
  RenderControlsStrip: ({ queueLabel, queueTitle }: any) => (
    <div
      data-testid="render-controls-strip"
      data-queue-label={queueLabel || ''}
      data-queue-title={queueTitle || ''}
    />
  ),
}));

vi.mock('@/components/overlays/ConfirmModal', () => ({
  ConfirmModal: ({ isOpen, title, message, onConfirm, onCancel }: any) => (
    <div data-testid="confirm-modal" data-open={String(Boolean(isOpen))}>
      <div data-testid="confirm-title">{title}</div>
      <div data-testid="confirm-message">{message}</div>
      <button type="button" onClick={onConfirm}>confirm</button>
      <button type="button" onClick={onCancel}>cancel</button>
    </div>
  ),
}));

vi.mock('@/pages/ChapterEditor/components/ResyncPreviewModal', () => ({
  ResyncPreviewModal: ({ isOpen, data, loading, onConfirm, onCancel }: any) => (
    <div
      data-testid="resync-preview-modal"
      data-open={String(Boolean(isOpen))}
      data-loading={String(Boolean(loading))}
      data-has-data={String(Boolean(data))}
    >
      <button type="button" onClick={onConfirm}>preview-confirm</button>
      <button type="button" onClick={onCancel}>preview-cancel</button>
    </div>
  ),
}));

vi.mock('@/pages/ChapterEditor/components/QueueNotice', () => ({
  QueueNotice: ({ message }: any) => <div data-testid="queue-notice">{message}</div>,
}));

vi.mock('@/pages/ChapterEditor/components/ScriptView', () => ({
  ScriptView: ({ viewMode, showSafeText, showNumbers, activeCharacterId, onAssign, onPaintTarget, paintArmed, brushSize, onMatchVoice, onOpenCue, onGenerateBatch, onAssignRange, data }: any) => (
    <div
      data-testid="script-view"
      data-view-mode={viewMode}
      data-safe-text={String(showSafeText)}
      data-show-numbers={String(showNumbers)}
      data-active-character-id={activeCharacterId || ''}
      data-paint-armed={String(Boolean(paintArmed))}
      data-brush-size={brushSize}
    >
      <button type="button" data-testid="script-view-assign" onClick={() => onAssign?.(['span-1'])}>
        assign
      </button>
      {(data?.spans ?? []).map((span: any) => (
        <span key={span.id}>
          <button type="button" data-testid={`paint-${span.id}`} onClick={() => onPaintTarget?.({ kind: 'spans', spanIds: [span.id], anchorSpanId: span.id }, null)}>paint</button>
          <button type="button" data-testid={`match-${span.id}`} onClick={() => onMatchVoice?.(span)}>match</button>
          <button type="button" data-testid={`glyph-${span.id}`} onClick={() => onOpenCue?.(span.id, null)}>cue</button>
          <button type="button" data-testid={`words-${span.id}`} onClick={() => onPaintTarget?.({ kind: 'range', range: { start_span_id: span.id, start_offset: 0, end_span_id: span.id, end_offset: 4 }, anchorSpanId: span.id }, null)}>words</button>
          <button type="button" data-testid={`selected-${span.id}`} onClick={() => onAssignRange?.({ start_span_id: span.id, start_offset: 0, end_span_id: span.id, end_offset: 2, character_id: 'char-1' }, [{ ...span, text: 'as seen' }])}>selected</button>
          <button type="button" data-testid={`held-${span.id}`} onClick={() => onPaintTarget?.({ kind: 'spans', spanIds: [span.id], anchorSpanId: span.id }, null, [{ ...span, text: 'as seen' }])}>held</button>
          <button type="button" data-testid={`render-${span.id}`} onClick={() => onGenerateBatch?.([span.id])}>render</button>
        </span>
      ))}
    </div>
  ),
}));

const mockUseBookDataContext = vi.mocked(useBookDataContext);
const mockUseStudioChapter = vi.mocked(useStudioChapter);
let latestStudioChapterState: any = null;

const CastToolBody = CastTool.component;

// A minimal workspace shell around Cast: real WorkspaceContext, with the
// shell side recorded so the tests can drive the View menu and read what
// Cast published.
const shell: {
  actions: WorkspaceActions | null;
  status: WorkspaceStatusReport | null;
  exit: ModeExitHandler | null;
  setView?: (mode: ScriptViewMode) => void;
  setSafe?: (value: boolean) => void;
  setNumbers?: (value: boolean) => void;
} = { actions: null, status: null, exit: null };

function WorkspaceHarness({ children }: { children: React.ReactNode }) {
  const [viewMode, setViewMode] = useState<ScriptViewMode>('book');
  const [showSafeText, setShowSafeText] = useState(false);
  const [showNumbers, setShowNumbers] = useState(false);
  shell.setView = setViewMode;
  shell.setSafe = setShowSafeText;
  shell.setNumbers = setShowNumbers;
  const bridge = useMemo<WorkspaceBridge>(() => ({
    view: { viewMode, setViewMode, showSafeText, setShowSafeText, showNumbers, setShowNumbers },
    reportStatus: (status) => { shell.status = status; },
    reportActions: (actions) => { shell.actions = actions; },
    registerModeExit: (handler) => { shell.exit = handler; },
    inspectorTarget: null,
    canvasHudTarget: null,
    focusMode: false,
    setFocusMode: () => undefined,
  }), [viewMode, showSafeText, showNumbers]);
  return <WorkspaceProvider value={bridge}>{children}</WorkspaceProvider>;
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function buildChapter(id: string, audio_status = 'ready') {
  return {
    id,
    project_id: 'book-1',
    title: id,
    audio_status,
    has_wav: false,
    has_mp3: false,
    has_m4a: false,
    char_count: 100,
  };
}

/** Set when the line holds another cue by the time it is removed. */
let removedByServer: unknown = null;
/** Set when the save fails. */
let nothingSaved = false;

let watchSaved: ((saved: any) => void) | undefined;
const savePaint = (lines: any[]) => watchSaved?.({
  body: { assignments: [{ span_ids: lines.map((line) => line.id) }], range_assignments: [] }, before: [], after: [],
});

function mockStudioChapter(chapterId: string, overrides: Record<string, unknown> = {}) {
  latestStudioChapterState = {
    chapter: { id: chapterId, title: chapterId, text_content: 'text', word_count: 2, char_count: 4, sent_count: 1 } as never,
    title: chapterId,
    text: 'text',
    analysis: null,
    analyzing: false,
    segments: [],
    scriptViewData: {
      chapter_id: chapterId,
      base_revision_id: 'rev-1',
      paragraphs: [{ id: 'para-1', span_ids: ['span-1'] }],
      spans: [{ id: 'span-1', order_index: 0, text: 'Hello', sanitized_text: 'Hello' }],
      render_batches: [],
      audio_groups: [],
    } as never,
    scriptViewLoading: false,
    characters: [],
    handleGenerate: vi.fn(),
    handleGenerateWithFallback: vi.fn(),
    renderAfterLeaving: vi.fn(),
    handleScriptAssign: vi.fn(),
    // As the collector does: a saved removal reports the cues it took away.
    handleScriptAssignRange: vi.fn(async (range: any, _c: unknown, _p: unknown, _o: unknown, extras?: any) => {
      if (extras?.seen && extras.performanceData === null) extras.onSaved?.(removedByServer ?? cuesUnder({ range }, extras.seen));
    }),
    handleScriptAssignEntries: vi.fn(async (entries: any[], _o: unknown, options?: any) => {
      if (options?.seen && !nothingSaved) options.onSaved?.(removedByServer ?? cuesUnder({ lineIds: entries.flatMap((e) => e.span_ids) }, options.seen));
    }),
    watchSaves: vi.fn((watch: (saved: any) => void) => { watchSaved = watch; }),
    // Every drawn line counts as painted and saved, so what is left to tell them apart is the voice.
    flushAssignments: vi.fn(async () => {
      const lines = latestStudioChapterState.scriptViewData?.spans ?? [];
      savePaint(lines);
      return lines;
    }),
    effectiveSelectedVoice: 'voice-1',
    effectivePendingSegmentIds: new Set(),
    chapterRenderRenderingSegmentIds: new Set(),
    chapterRenderQueuedSegmentIds: new Set(),
    chapterRenderRenderingBatchProgressById: {},
    playingSegmentId: null,
    playingSegmentIds: new Set(),
    playbackQueue: [],
    playSegment: vi.fn(),
    handleSave: vi.fn().mockResolvedValue(true),
    hasUnsavedChanges: true,
    exportingFormat: null,
    handleRequestResyncPreview: vi.fn(),
    handleConfirmResync: vi.fn(),
    handleExportAudio: vi.fn(),
    handleCopyDebugState: vi.fn(),
    confirmConfig: { title: 'Confirm', message: 'Message', onConfirm: vi.fn(), confirmText: 'Go' },
    isPreviewingResync: true,
    resyncPreviewData: {
      total_segments_before: 2,
      total_segments_after: 2,
      preserved_assignments_count: 2,
      lost_assignments_count: 0,
      affected_character_names: [],
      is_destructive: false,
    },
    isResyncing: false,
    queueNotice: 'Queued',
    setIsPreviewingResync: vi.fn(),
    setConfirmConfig: vi.fn(),
    loadChapter: vi.fn(),
    selectedCharacterId: null,
    setSelectedCharacterId: vi.fn(),
    selectedProfileName: null,
    setSelectedProfileName: vi.fn(),
    expandedCharacterId: null,
    setExpandedCharacterId: vi.fn(),
    handleUpdateCharacterColor: vi.fn(),
    renderGroupCount: 4,
    ...overrides,
  };
  mockUseStudioChapter.mockReturnValue(latestStudioChapterState as never);
}

function mockBookDataContext(overrides: Record<string, unknown> = {}) {
  mockUseBookDataContext.mockReturnValue({
    bookId: 'book-1',
    chapters: [buildChapter('c1'), buildChapter('c2'), buildChapter('c3')],
    jobs: {},
    segmentProgress: {},
    project: null,
    characters: [],
    availableAudiobooks: [],
    loading: false,
    selectedVoice: 'voice-1',
    setSelectedVoice: vi.fn(),
    speakerProfiles: [],
    speakers: [],
    engines: [],
    mergedVoices: [],
    effectiveProjectVoice: 'voice-1',
    projectVoiceStatus: { enabled: true, message: '' },
    projectDefaultVoiceLabel: 'Default Speaker',
    totalRuntime: 0,
    totalPredicted: null,
    hasUnrendered: true,
    actions: {
      submitting: false,
      handleCreateChapter: vi.fn(),
      handleUpdateProject: vi.fn(),
      handleDeleteChapter: vi.fn(),
      handleReorderChapters: vi.fn(),
      handleQueueChapter: vi.fn(),
      handleResetChapterAudio: vi.fn(),
      handleQueueAllUnprocessed: vi.fn(),
      handleAssembleProject: vi.fn(),
      handleDeleteAudiobook: vi.fn(),
      handleSaveBackup: vi.fn(),
      handleDeleteBackup: vi.fn(),
      handleUpdateBackupMetadata: vi.fn(),
      handleUpdateAudiobookMetadata: vi.fn(),
      handleProjectVoiceChange: vi.fn(),
    },
    segmentUpdate: undefined,
    chapterUpdate: undefined,
    reload: vi.fn(),
    segments: [],
    selectedCharacterId: null,
    setSelectedCharacterId: vi.fn(),
    selectedProfileName: null,
    setSelectedProfileName: vi.fn(),
    expandedCharacterId: null,
    setExpandedCharacterId: vi.fn(),
    handleUpdateCharacterColor: vi.fn(),
    handleVoiceChange: vi.fn(),
    availableVoices: [],
    chapterDefaultVoiceLabel: 'Use Project Default',
    localVoice: '',
    ...overrides,
  } as never);
}

describe('CastTool', () => {
  it('mounts the selected chapter, follows the View menu, and publishes its commands to the toolbar', async () => {
    mockBookDataContext({
      jobs: {
        active: {
          id: 'job-c2',
          engine: 'xtts',
          chapter_file: 'chapter-c2.txt',
          status: 'running',
          created_at: 200,
          safe_mode: false,
          make_mp3: false,
          progress: 0.5,
          warning_count: 0,
          project_id: 'book-1',
          chapter_id: 'c2',
          classification: 'chapter',
        } as never,
      },
    });
    mockStudioChapter('c2', {
      selectedCharacterId: 'char-1',
      selectedProfileName: 'Profile 1',
      analysis: { char_count: 101 },
      analyzing: true,
      queueButtonLabel: 'Complete',
      handleQueue: vi.fn(),
      handleStopAll: vi.fn(),
      saving: false,
      submitting: false,
    });

    render(
      <MemoryRouter initialEntries={['/book/book-1/chapter/c2?chapter=c2']}>
        <WorkspaceHarness>
          <Routes>
            <Route path="/book/:bookId/chapter/:chapterId" element={<CastToolBody />} />
          </Routes>
        </WorkspaceHarness>
        <LocationProbe />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(mockUseStudioChapter).toHaveBeenCalledWith(expect.objectContaining({ chapterId: 'c2' }));
    });

    expect(screen.getByTestId('stage-studio')).toBeInTheDocument();
    expect(screen.getByTestId('script-view')).toHaveAttribute('data-view-mode', 'book');
    expect(screen.getByTestId('script-view')).toHaveAttribute('data-safe-text', 'false');
    expect(screen.getByTestId('script-view')).toHaveAttribute('data-show-numbers', 'false');
    // Cast opens on the Select tool: nothing paints until a brush is picked.
    expect(screen.getByTestId('script-view')).toHaveAttribute('data-active-character-id', '');
    expect(screen.getByTestId('script-view')).toHaveAttribute('data-paint-armed', 'false');
    expect(screen.getByTestId('analysis-strip')).toHaveAttribute('data-chapter-id', 'c2');
    expect(screen.getByTestId('analysis-strip')).toHaveAttribute('data-has-analysis', 'true');

    act(() => shell.setView?.('script'));
    expect(screen.getByTestId('script-view')).toHaveAttribute('data-view-mode', 'script');
    act(() => shell.setSafe?.(true));
    expect(screen.getByTestId('script-view')).toHaveAttribute('data-safe-text', 'true');
    act(() => shell.setNumbers?.(true));
    expect(screen.getByTestId('script-view')).toHaveAttribute('data-show-numbers', 'true');

    expect(shell.status).toEqual({ lines: 1, byNarrator: 1, saveState: 'unsaved' });
    expect(shell.actions?.renderLabel).toBe('Complete render');

    shell.actions?.onCommitText?.();
    expect(latestStudioChapterState.handleRequestResyncPreview).toHaveBeenCalledTimes(1);
    shell.actions?.onExport?.('mp3');
    expect(latestStudioChapterState.handleExportAudio).toHaveBeenCalledWith('mp3');
    shell.actions?.onComplete?.();
    shell.actions?.onRender?.();
    expect(latestStudioChapterState.handleQueue).toHaveBeenCalledTimes(2);
    shell.actions?.onStopRender?.();
    expect(latestStudioChapterState.handleStopAll).toHaveBeenCalledTimes(1);

    act(() => shell.actions?.onSaveAndPrev?.());
    expect(latestStudioChapterState.handleSave).toHaveBeenCalledWith('c2', 'text');
    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toBe('/book/book-1/chapter/c1');
    });
  });

  it('navigates the chapter route on Save and next so the route stays the single source for the active chapter', async () => {
    mockBookDataContext({ chapters: [buildChapter('c1'), buildChapter('c2'), buildChapter('c3')] });
    mockStudioChapter('c1');

    render(
      <MemoryRouter initialEntries={['/book/book-1/chapter/c1?chapter=c1']}>
        <WorkspaceHarness>
          <Routes>
            <Route path="/book/:bookId/chapter/:chapterId" element={<CastToolBody />} />
          </Routes>
        </WorkspaceHarness>
        <LocationProbe />
      </MemoryRouter>,
    );

    await waitFor(() => expect(shell.actions?.onSaveAndNext).toBeDefined());
    act(() => shell.actions?.onSaveAndNext?.());

    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toBe('/book/book-1/chapter/c2');
    });
  });

  describe('render on leaving Cast', () => {
    const span = (id: string, character_id: string | null, speaker_profile_name: string | null = null) => ({
      id, order_index: 0, text: id, sanitized_text: id, character_id, speaker_profile_name,
      status: 'rendered', audio_file_path: null, audio_generated_at: null, char_count: 1, sanitized_char_count: 1,
    });
    const scriptData = (spans: unknown[]) => ({
      chapter_id: 'c1', base_revision_id: 'rev', paragraphs: [], spans, render_batches: [], audio_groups: [],
    });

    function renderCast() {
      return render(
        <MemoryRouter initialEntries={['/book/book-1/chapter/c1?chapter=c1']}>
          <WorkspaceHarness>
            <Routes>
              <Route path="/book/:bookId/chapter/:chapterId" element={<CastToolBody />} />
            </Routes>
          </WorkspaceHarness>
        </MemoryRouter>,
      );
    }

    it('queues exactly the lines whose voice changed or that were split since Cast opened, after queued paints land', async () => {
      mockBookDataContext();
      mockStudioChapter('c1', { scriptViewData: scriptData([span('a', null), span('b', 'marcus', 'Natural'), span('c', 'maren')]) });
      const { rerender } = renderCast();

      // b repainted, c split into c and c2, a untouched.
      mockStudioChapter('c1', {
        scriptViewData: scriptData([span('a', null), span('b', 'dov', 'Natural'), span('c', 'maren'), span('c2', 'maren')]),
      });
      rerender(
        <MemoryRouter initialEntries={['/book/book-1/chapter/c1?chapter=c1']}>
          <WorkspaceHarness>
            <Routes>
              <Route path="/book/:bookId/chapter/:chapterId" element={<CastToolBody />} />
            </Routes>
          </WorkspaceHarness>
        </MemoryRouter>,
      );

      act(() => shell.exit?.());
      expect(latestStudioChapterState.flushAssignments).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(latestStudioChapterState.renderAfterLeaving).toHaveBeenCalledTimes(1));
      expect(latestStudioChapterState.renderAfterLeaving).toHaveBeenCalledWith(['b', 'c2']);
    });

    it('renders a word paint that settles after leaving Cast', async () => {
      mockBookDataContext();
      let settle!: (value: unknown) => void;
      const flushAssignments = vi.fn(() => new Promise((resolve) => { settle = resolve; }));
      mockStudioChapter('c1', { scriptViewData: scriptData([span('a', null)]), flushAssignments });
      renderCast();
      act(() => shell.exit?.());
      expect(flushAssignments).toHaveBeenCalled();
      const lines = scriptData([span('a', null), span('a2', 'marcus')]).spans;
      await act(async () => { savePaint(lines); settle(lines); });
      expect(latestStudioChapterState.renderAfterLeaving).toHaveBeenCalledWith(['a2']);
    });

    describe('after a chapter render sent from Cast', () => {
      const tree = () => (
        <MemoryRouter initialEntries={['/book/book-1/chapter/c1?chapter=c1']}>
          <WorkspaceHarness>
            <Routes>
              <Route path="/book/:bookId/chapter/:chapterId" element={<CastToolBody />} />
            </Routes>
          </WorkspaceHarness>
        </MemoryRouter>
      );
      const castThenRender = async (accepted: boolean) => {
        mockBookDataContext();
        const handleQueue = vi.fn((onSubmit?: (sent: Promise<boolean>) => void) => onSubmit?.(Promise.resolve(accepted)));
        mockStudioChapter('c1', { scriptViewData: scriptData([span('a', null), span('b', null)]), handleQueue });
        const view = renderCast();
        mockStudioChapter('c1', { scriptViewData: scriptData([span('a', 'marcus'), span('b', null)]), handleQueue });
        view.rerender(tree());
        await act(async () => { shell.actions?.onRender?.(); });
        return { ...view, handleQueue };
      };
      const leave = () => act(async () => { shell.exit?.(); });

      it('does not render the cast lines again on leaving', async () => {
        await castThenRender(true);
        await leave();
        expect(latestStudioChapterState.flushAssignments).toHaveBeenCalledTimes(1);
        expect(latestStudioChapterState.renderAfterLeaving).not.toHaveBeenCalled();
      });

      it('renders only a line cast after that render', async () => {
        const { rerender, handleQueue } = await castThenRender(true);
        mockStudioChapter('c1', { scriptViewData: scriptData([span('a', 'marcus'), span('b', 'dov')]), handleQueue });
        rerender(tree());
        await leave();
        expect(latestStudioChapterState.renderAfterLeaving).toHaveBeenCalledWith(['b']);
      });

      it.each([
        ['does not render committed text again when its lines came back with new ids', true, null],
        ['still renders committed text whose render was refused after the reload', false, ['a-new', 'b-new']],
      ])('%s', async (_name, accepted, onLeave) => {
        mockBookDataContext();
        let answer!: (ok: boolean) => void;
        const handleConfirmResync = vi.fn(async (_render: boolean, onSubmit?: (sent: Promise<boolean>) => void) => {
          onSubmit?.(new Promise((resolve) => { answer = resolve; }));
        });
        mockStudioChapter('c1', { scriptViewData: scriptData([span('a', null)]), handleConfirmResync });
        const { rerender } = renderCast();
        await act(async () => { screen.getByText('preview-confirm').click(); });
        // The reload lands before the answer, as it does in the app.
        mockStudioChapter('c1', { scriptViewData: scriptData([span('a-new', null), span('b-new', null)]), handleConfirmResync });
        rerender(tree());
        await act(async () => { answer(accepted); });
        await leave();
        expect(latestStudioChapterState.flushAssignments).toHaveBeenCalledTimes(1);
        if (onLeave) expect(latestStudioChapterState.renderAfterLeaving).toHaveBeenCalledWith(onLeave);
        else expect(latestStudioChapterState.renderAfterLeaving).not.toHaveBeenCalled();
      });

      it('waits for a render still being sent when leaving', async () => {
        mockBookDataContext();
        let answer!: (ok: boolean) => void;
        const handleQueue = vi.fn((onSubmit?: (sent: Promise<boolean>) => void) => onSubmit?.(new Promise((resolve) => { answer = resolve; })));
        mockStudioChapter('c1', { scriptViewData: scriptData([span('a', null)]), handleQueue });
        const { rerender } = renderCast();
        mockStudioChapter('c1', { scriptViewData: scriptData([span('a', 'marcus')]), handleQueue });
        rerender(tree());
        act(() => shell.actions?.onRender?.());
        await leave();
        await act(async () => { answer(true); });
        expect(latestStudioChapterState.flushAssignments).toHaveBeenCalledTimes(1);
        expect(latestStudioChapterState.renderAfterLeaving).not.toHaveBeenCalled();
      });

      it.each([
        ['leaves out a line already rendered from the script view', ['a'], ['b']],
        ['still renders a line whose own render was refused', [], ['a', 'b']],
      ])('%s', async (_name, taken, onLeave) => {
        mockBookDataContext();
        const handleGenerateWithFallback = vi.fn().mockResolvedValue(taken);
        mockStudioChapter('c1', { scriptViewData: scriptData([span('a', null), span('b', null)]), handleGenerateWithFallback });
        const { rerender } = renderCast();
        mockStudioChapter('c1', { scriptViewData: scriptData([span('a', 'marcus'), span('b', 'dov')]), handleGenerateWithFallback });
        rerender(tree());
        await act(async () => { screen.getByTestId('render-a').click(); });
        await leave();
        expect(latestStudioChapterState.renderAfterLeaving).toHaveBeenCalledWith(onLeave);
      });

      it('still renders the cast lines when the render was refused', async () => {
        await castThenRender(false);
        await leave();
        expect(latestStudioChapterState.renderAfterLeaving).toHaveBeenCalledWith(['a']);
      });
    });

    it('queues nothing when no voice changed', () => {
      mockBookDataContext();
      mockStudioChapter('c1', { scriptViewData: scriptData([span('a', null), span('b', 'marcus')]) });
      renderCast();
      act(() => shell.exit?.());
      expect(latestStudioChapterState.renderAfterLeaving).not.toHaveBeenCalled();
    });
  });

  it('reports Save failed while a refused stale text save waits on the user', async () => {
    mockBookDataContext();
    mockStudioChapter('c1', { saveConflictError: 'This chapter changed somewhere else.', saving: false });

    render(
      <MemoryRouter initialEntries={['/book/book-1/chapter/c1?chapter=c1']}>
        <WorkspaceHarness>
          <Routes>
            <Route path="/book/:bookId/chapter/:chapterId" element={<CastToolBody />} />
          </Routes>
        </WorkspaceHarness>
      </MemoryRouter>,
    );

    await waitFor(() => expect(shell.status?.saveState).toBe('error'));
  });

  it('says why Save and next did nothing while a refused text save waits, and offers the server copy again', async () => {
    mockBookDataContext({ chapters: [buildChapter('c1'), buildChapter('c2')] });
    const loadServerCopy = vi.fn();
    mockStudioChapter('c1', {
      saveConflictError: 'This chapter changed somewhere else.',
      handleSave: vi.fn().mockResolvedValue(false),
      loadServerCopy,
    });
    toasts.length = 0;

    render(
      <MemoryRouter initialEntries={['/book/book-1/chapter/c1?chapter=c1']}>
        <WorkspaceHarness>
          <Routes>
            <Route path="/book/:bookId/chapter/:chapterId" element={<CastToolBody />} />
          </Routes>
        </WorkspaceHarness>
        <LocationProbe />
      </MemoryRouter>,
    );
    await waitFor(() => expect(shell.actions?.onSaveAndNext).toBeDefined());
    await act(async () => { shell.actions?.onSaveAndNext?.(); });

    expect(screen.getByTestId('location').textContent).toBe('/book/book-1/chapter/c1?chapter=c1');
    expect(toasts).toHaveLength(1);
    expect(toasts[0].message).toBe('This chapter changed somewhere else');
    expect(toasts[0].action?.label).toBe('Load server copy');
    toasts[0].action?.onClick();
    expect(loadServerCopy).toHaveBeenCalledTimes(1);
  });

  it('takes the chapter from the route, never from a ?chapter= that names another one', async () => {
    mockBookDataContext({ chapters: [buildChapter('c1'), buildChapter('c2')] });
    mockStudioChapter('c2');
    mockUseStudioChapter.mockClear();

    render(
      <MemoryRouter initialEntries={['/book/book-1/chapter/c2?chapter=c1']}>
        <Routes>
          <Route path="/book/:bookId/chapter/:chapterId" element={<CastToolBody />} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(mockUseStudioChapter).toHaveBeenCalledWith(expect.objectContaining({ chapterId: 'c2' }));
    });
    for (const [args] of mockUseStudioChapter.mock.calls) {
      expect((args as { chapterId: string }).chapterId).toBe('c2');
    }
    // Cast does not rewrite the query either.
    expect(screen.getByTestId('location').textContent).toBe('/book/book-1/chapter/c2?chapter=c1');
  });

  it('wires ScriptView assign clicks to handleScriptAssign with the active brush', async () => {
    mockBookDataContext();
    mockStudioChapter('c1', {
      selectedCharacterId: 'char-1',
      selectedProfileName: 'Profile 1',
    });

    render(
      <MemoryRouter initialEntries={['/book/book-1/chapter/c1?chapter=c1']}>
        <Routes>
          <Route path="/book/:bookId/chapter/:chapterId" element={<CastToolBody />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('script-view-assign')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('script-view-assign'));

    expect(latestStudioChapterState.handleScriptAssign).toHaveBeenCalledWith(
      ['span-1'],
      'char-1',
      'Profile 1',
      expect.any(Function),
    );
  });
});

describe('CastTool painting', () => {
  const line = (id: string, character_id: string | null, extra: Record<string, unknown> = {}) => ({
    id, order_index: 0, text: `${id} text`, sanitized_text: `${id} text`, character_id, speaker_profile_name: character_id ? 'Natural' : null,
    status: 'draft', audio_file_path: null, audio_generated_at: null, char_count: 1, sanitized_char_count: 1, ...extra,
  });
  const STAGE = { kind: 'stage_direction', rendering: {} };

  // A stateful stand-in for useStudioChapter's brush state so the tool's own
  // state and the hook's selection move together, as in the app.
  function StatefulCast() {
    const [selectedCharacterId, setSelectedCharacterId] = useState<string | null>(null);
    const [selectedProfileName, setSelectedProfileName] = useState<string | null>(null);
    // Handlers stay the same mock functions, so assertions on latestStudioChapterState still see the calls.
    mockUseStudioChapter.mockReturnValue({ ...latestStudioChapterState, selectedCharacterId, setSelectedCharacterId, selectedProfileName, setSelectedProfileName } as never);
    return <CastToolBody />;
  }

  function renderPainting(spans: unknown[], characters: unknown[] = [{ id: 'char-1', name: 'Marcus', color: '#7F77DD' }], Shell: ComponentType<{ children: ReactNode }> = Fragment) {
    mockBookDataContext();
    mockStudioChapter('c1', {
      characters,
      scriptViewData: { chapter_id: 'c1', base_revision_id: 'rev', paragraphs: [{ id: 'p', span_ids: spans.map((s: any) => s.id) }], spans, render_batches: [], audio_groups: [] },
    });
    return render(
      <MemoryRouter initialEntries={['/book/book-1/chapter/c1?chapter=c1']}>
        <Shell>
          <Routes>
            <Route path="/book/:bookId/chapter/:chapterId" element={<StatefulCast />} />
          </Routes>
        </Shell>
      </MemoryRouter>,
    );
  }

  it('a voice paint sends the armed character and its variation', async () => {
    renderPainting([line('s1', null)]);
    fireEvent.click(screen.getByTestId('arm-char-1'));
    expect(await screen.findByTestId('script-view')).toHaveAttribute('data-paint-armed', 'true');
    fireEvent.click(screen.getByTestId('paint-s1'));
    expect(latestStudioChapterState.handleScriptAssign).toHaveBeenCalledWith(['s1'], 'char-1', 'Profile 1', expect.any(Function));
  });

  it('painting a voice over a stage direction turns it back into speech (performance_data null)', async () => {
    renderPainting([line('s1', null, { performance_data: STAGE })]);
    fireEvent.click(screen.getByTestId('arm-char-1'));
    fireEvent.click(await screen.findByTestId('paint-s1'));
    expect(latestStudioChapterState.handleScriptAssignEntries).toHaveBeenCalledWith(
      [{ span_ids: ['s1'], character_id: 'char-1', speaker_profile_name: 'Profile 1', performance_data: null }],
      expect.any(Function),
    );
  });

  it('S loads the Stage Direction brush and a paint stores kind stage_direction', async () => {
    renderPainting([line('s1', 'char-1')]);
    fireEvent.keyDown(window, { key: 's' });
    expect(await screen.findByTestId('cast-palette')).toHaveAttribute('data-tool', 'stage');
    expect(screen.getByTestId('painting-hud')).toHaveTextContent('Stage direction · click a sentence');
    fireEvent.click(screen.getByTestId('paint-s1'));
    expect(latestStudioChapterState.handleScriptAssign).toHaveBeenCalledWith(['s1'], 'CLEAR_ASSIGNMENT', null, expect.any(Function), { performanceData: STAGE });
  });

  it('P loads the Performance Cue brush; a paint opens the Cue Editor and saving writes the cue on the line, voice kept', async () => {
    renderPainting([line('s1', 'char-1')]);
    fireEvent.keyDown(window, { key: 'p' });
    expect(await screen.findByTestId('cast-palette')).toHaveAttribute('data-tool', 'cue');
    fireEvent.click(screen.getByTestId('paint-s1'));
    const editor = await screen.findByTestId('cue-editor');
    fireEvent.click(within(editor).getAllByRole('radio', { name: 'Slow' })[0]);
    fireEvent.change(await within(editor).findByLabelText('Acting note'), { target: { value: 'voice catches' } });
    expect(await screen.findByTestId('cue-editor-preview')).toHaveTextContent('[slowly | voice catches]');
    fireEvent.click(screen.getByTestId('cue-editor-save'));
    expect(screen.queryByTestId('cue-editor')).toBeNull();
    expect(latestStudioChapterState.handleScriptAssignEntries).toHaveBeenCalledWith([{
      span_ids: ['s1'],
      character_id: 'char-1',
      speaker_profile_name: 'Natural',
      performance_data: {
        kind: 'dialogue',
        rendering: {},
        performance: { delivery: { pace: 'slow', pitch: null, volume: null, pause_before_ms: null, pause_after_ms: null, emphasis: [] }, acting_note: 'voice catches' },
      },
    }], expect.any(Function), { keepVoice: true, seen: expect.any(Array) });
  });

  it('clicking a cue glyph reopens the Cue Editor with that line’s cue', async () => {
    const cue = { kind: 'narration', rendering: {}, performance: { acting_note: 'whispered', emotion: { primary: 'sad', secondary: [], intensity: 0.7 } } };
    renderPainting([line('s1', null, { performance_data: cue })]);
    fireEvent.click(screen.getByTestId('glyph-s1'));
    const editor = await screen.findByTestId('cue-editor');
    expect(within(editor).getByLabelText('Acting note')).toHaveValue('whispered');
    expect(screen.getByTestId('cue-editor-preview')).toHaveTextContent('[sad, whispered]');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('cue-editor')).toBeNull();
  });

  describe('Undo after Remove cue', () => {
    const cue = {
      kind: 'narration',
      rendering: {},
      performance: {
        acting_note: 'voice catches',
        emotion: { primary: 'wistful', secondary: ['calm'], intensity: 0.7 },
        delivery: { pace: '0.9x', pitch: 'low', volume: 'murmured', pause_before_ms: 300, pause_after_ms: 900, emphasis: [] },
      },
    };
    const newer = { kind: 'narration', rendering: {}, performance: { delivery: { volume: 'shout' } } };
    const serverHas = (performance_data: unknown) => vi.mocked(api.fetchScriptView).mockResolvedValue({
      base_revision_id: 'rev-now',
      spans: [{ id: 's1', order_index: 0, text: 's1 text', character_id: null, speaker_profile_name: 'Fake - A', performance_data }],
    } as never);

    const removeCue = async (Shell?: ComponentType<{ children: ReactNode }>) => {
      toasts.length = 0;
      dismissed.length = 0;
      vi.mocked(api.saveScriptAssignments).mockClear();
      vi.mocked(api.fetchScriptView).mockClear();
      const view = renderPainting([line('s1', null, { performance_data: cue })], undefined, Shell);
      fireEvent.click(screen.getByTestId('glyph-s1'));
      fireEvent.click(within(await screen.findByTestId('cue-editor')).getByRole('button', { name: 'Remove cue' }));
      expect(toasts[0].message).toBe('Cue removed');
      expect(toasts[0].action?.label).toBe('Undo');
      return view;
    };

    it.each(['open', 'left'])('puts the exact cue back at the newest revision (Cast %s)', async (cast) => {
      serverHas(null);
      const view = await removeCue();
      if (cast === 'left') view.unmount();
      toasts[0].action?.onClick();
      await waitFor(() => expect(api.saveScriptAssignments).toHaveBeenCalledWith('c1', {
        base_revision_id: 'rev-now',
        assignments: [{ span_ids: ['s1'], character_id: null, speaker_profile_name: 'Fake - A', performance_data: cue }],
        range_assignments: [],
      }));
    });

    it('renders a cue brought back after leaving Cast and coming back', async () => {
      serverHas(null);
      const first = await removeCue(WorkspaceHarness);
      await act(async () => { shell.exit?.(); });
      // The closed Cast has nothing left to save.
      latestStudioChapterState.flushAssignments.mockResolvedValue([]);
      first.unmount();
      renderPainting([line('s1', null)], undefined, WorkspaceHarness);
      const back = [line('s1', null, { performance_data: cue })];
      vi.mocked(api.saveScriptAssignments).mockResolvedValueOnce({ base_revision_id: 'rev-2', spans: back } as never);
      latestStudioChapterState.renderAfterLeaving.mockClear();
      latestStudioChapterState.flushAssignments.mockResolvedValue(back);
      await act(async () => { toasts[0].action?.onClick(); });
      await waitFor(() => expect(api.saveScriptAssignments).toHaveBeenCalled());
      await act(async () => { shell.exit?.(); });
      expect(latestStudioChapterState.renderAfterLeaving).toHaveBeenCalledWith(['s1']);
    });

    const piece = (id: string, order_index: number, text: string) => ({ id, order_index, text, character_id: null, speaker_profile_name: 'Fake - A', performance_data: null });
    const restored = (id: string) => expect.objectContaining({
      assignments: [{ span_ids: [id], character_id: null, speaker_profile_name: 'Fake - A', performance_data: cue }],
      range_assignments: [],
    });

    it('keeps the voice on a removal from some words, and Undo restores only those words', async () => {
      toasts.length = 0;
      vi.mocked(api.saveScriptAssignments).mockClear();
      const after = { base_revision_id: 'rev-split', spans: [piece('s1', 0, 's1 t'), piece('new-1', 1, 'ext')] } as never;
      vi.mocked(api.fetchScriptView).mockResolvedValue(after);
      vi.mocked(api.saveScriptAssignments).mockResolvedValue(after);
      renderPainting([line('s1', null, { speaker_profile_name: 'Fake - A', performance_data: cue })]);
      fireEvent.keyDown(window, { key: 'p' });
      const words = await screen.findByTestId('words-s1');
      fireEvent.click(words);
      fireEvent.click(within(await screen.findByTestId('cue-editor')).getByRole('button', { name: 'Remove cue' }));
      expect(latestStudioChapterState.handleScriptAssignRange.mock.calls.at(-1)?.[4]).toEqual({ performanceData: null, keepVoice: true, seen: expect.any(Array), onLost: expect.any(Function), onSaved: expect.any(Function) });
      toasts[0].action?.onClick();
      await waitFor(() => expect(api.saveScriptAssignments).toHaveBeenCalledWith('c1', restored('s1')));
      expect(api.saveScriptAssignments).toHaveBeenCalledTimes(1);
    });

    it('restores the pieces split off a whole line, not only the first', async () => {
      toasts.length = 0;
      vi.mocked(api.saveScriptAssignments).mockClear();
      // A paint that was waiting split the line before the removal saved.
      const after = { base_revision_id: 'rev-split', spans: [piece('s1', 0, 's1 '), piece('new-1', 1, 'text'), piece('s2', 2, 's2 text')] } as never;
      vi.mocked(api.fetchScriptView).mockResolvedValue(after);
      vi.mocked(api.saveScriptAssignments).mockResolvedValue(after);
      renderPainting([line('s1', null, { performance_data: cue }), line('s2', null, { order_index: 1 })]);
      fireEvent.click(screen.getByTestId('glyph-s1'));
      fireEvent.click(within(await screen.findByTestId('cue-editor')).getByRole('button', { name: 'Remove cue' }));
      toasts[0].action?.onClick();
      await waitFor(() => expect(api.saveScriptAssignments).toHaveBeenCalledTimes(2));
      expect(vi.mocked(api.saveScriptAssignments).mock.calls.map((call) => call[1])).toEqual([restored('s1'), restored('new-1')]);
    });

    it('writes nothing onto a line that has since become a stage direction', async () => {
      serverHas(STAGE);
      await removeCue();
      toasts[0].action?.onClick();
      await waitFor(() => expect(toasts.at(-1)?.message).toBe('Could not undo. This line has changed.'));
      expect(api.saveScriptAssignments).not.toHaveBeenCalled();
    });

    it('keeps the Undo when some lines of the removal saved', async () => {
      await removeCue();
      dismissed.length = 0;
      const options = latestStudioChapterState.handleScriptAssignEntries.mock.calls.at(-1)?.[2];
      act(() => { options.onSaved?.([]); options.onLost(); });
      expect(dismissed).toEqual([]);
    });

    it('tells a conflict what to do now and asks for no reload', async () => {
      await removeCue();
      latestStudioChapterState.setConfirmConfig.mockClear();
      latestStudioChapterState.loadChapter.mockClear();
      act(() => latestStudioChapterState.handleScriptAssignEntries.mock.calls.at(-1)?.[1]());
      const dialog = latestStudioChapterState.setConfirmConfig.mock.calls.at(-1)?.[0];
      expect(dialog.isAlert).toBe(true);
      expect(dialog.message).toBe('This chapter was changed somewhere else, so your change was not saved. The page now shows the newest version. Paint the named words again.');
      dialog.onConfirm();
      expect(latestStudioChapterState.loadChapter).not.toHaveBeenCalled();
    });

    it('puts back the cue that was on the line when it was removed', async () => {
      const newer = { kind: 'narration', rendering: {}, performance: { acting_note: 'newer' } };
      const painted = cuesUnder({ lineIds: ['s1'] }, [line('s1', null, { performance_data: cue })] as never)[0].painted;
      removedByServer = [{ id: 's1', painted, data: newer }];
      serverHas(null);
      await removeCue();
      removedByServer = null;
      toasts[0].action?.onClick();
      await waitFor(() => expect(vi.mocked(api.saveScriptAssignments).mock.calls.at(-1)?.[1].assignments?.[0].performance_data).toEqual(newer));
    });

    it('says there is nothing to undo when the cue was already gone somewhere else', async () => {
      removedByServer = [];
      serverHas(null);
      await removeCue();
      removedByServer = null;
      toasts[0].action?.onClick();
      await waitFor(() => expect(toasts.at(-1)?.message).toBe('Nothing to undo'));
      expect(api.fetchScriptView).not.toHaveBeenCalled();
      expect(api.saveScriptAssignments).not.toHaveBeenCalled();
    });

    it('takes the Undo back when the removal does not save', async () => {
      nothingSaved = true;
      await removeCue();
      nothingSaved = false;
      dismissed.length = 0;
      act(() => latestStudioChapterState.handleScriptAssignEntries.mock.calls.at(-1)?.[2].onLost());
      expect(dismissed).toContain('cue-undo:s1');
    });

    it('reads the chapter back when an Undo save fails', async () => {
      serverHas(null);
      await removeCue();
      latestStudioChapterState.loadChapter.mockClear();
      vi.mocked(api.saveScriptAssignments).mockRejectedValueOnce(new Error('down'));
      vi.spyOn(console, 'error').mockImplementation(() => {});
      toasts[0].action?.onClick();
      await waitFor(() => expect(latestStudioChapterState.loadChapter).toHaveBeenCalledWith('undo-cue-removal'));
    });

    it('says some words were left when only some can be restored', async () => {
      toasts.length = 0;
      const after = { base_revision_id: 'rev-split', spans: [piece('s1', 0, 's1 '), { ...piece('new-1', 1, 'text'), performance_data: STAGE }, piece('s2', 2, 's2 text')] } as never;
      vi.mocked(api.fetchScriptView).mockResolvedValue(after);
      vi.mocked(api.saveScriptAssignments).mockResolvedValue(after);
      renderPainting([line('s1', null, { performance_data: cue }), line('s2', null, { order_index: 1 })]);
      fireEvent.click(screen.getByTestId('glyph-s1'));
      fireEvent.click(within(await screen.findByTestId('cue-editor')).getByRole('button', { name: 'Remove cue' }));
      toasts[0].action?.onClick();
      await waitFor(() => expect(toasts.at(-1)?.message).toBe('Some words were left as they are.'));
    });

    it('changes nothing and says so when the server line has a newer cue', async () => {
      serverHas(newer);
      await removeCue();
      toasts[0].action?.onClick();
      await waitFor(() => expect(toasts.at(-1)?.message).toBe('Could not undo. This line has a newer cue.'));
      expect(api.saveScriptAssignments).not.toHaveBeenCalled();
    });

    it('waits for the removal to save before reading the line', async () => {
      serverHas(null);
      let saved: () => void = () => {};
      toasts.length = 0;
      renderPainting([line('s1', null, { performance_data: cue })]);
      latestStudioChapterState.handleScriptAssignEntries.mockReturnValue(new Promise<void>((resolve) => { saved = resolve; }));
      vi.mocked(api.fetchScriptView).mockClear();
      fireEvent.click(screen.getByTestId('glyph-s1'));
      fireEvent.click(within(await screen.findByTestId('cue-editor')).getByRole('button', { name: 'Remove cue' }));
      toasts[0].action?.onClick();
      await act(async () => {});
      expect(api.fetchScriptView).not.toHaveBeenCalled();
      saved();
      await waitFor(() => expect(api.fetchScriptView).toHaveBeenCalledWith('c1'));
    });

    it('asks for the toasts at the top while the cue editor is open', async () => {
      renderPainting([line('s1', null, { performance_data: cue })]);
      fireEvent.click(screen.getByTestId('glyph-s1'));
      expect(await screen.findByTestId('cue-editor')).toHaveAttribute('data-toasts', 'top');
    });

    it('takes the toast away once a newer cue is saved on that line', async () => {
      await removeCue();
      fireEvent.click(screen.getByTestId('glyph-s1'));
      const editor = await screen.findByTestId('cue-editor');
      const save = within(editor).getByRole('button', { name: 'Save cue' });
      fireEvent.change(within(editor).getByLabelText('Acting note'), { target: { value: 'firm' } });
      fireEvent.click(save);
      await waitFor(() => expect(dismissed).toEqual(['cue-undo:s1']));
    });
  });

  describe('lines that move between a click and the save', () => {
    const redraw = (spans: unknown[]) => act(() => {
      mockStudioChapter('c1', {
        characters: [],
        scriptViewData: { chapter_id: 'c1', base_revision_id: 'rev-2', paragraphs: [{ id: 'p', span_ids: spans.map((s: any) => s.id) }], spans, render_batches: [], audio_groups: [] },
        handleScriptAssignEntries: latestStudioChapterState.handleScriptAssignEntries,
      });
      shell.setNumbers?.(true);
    });
    const saveNote = async () => {
      const editor = await screen.findByTestId('cue-editor');
      fireEvent.change(within(editor).getByLabelText('Acting note'), { target: { value: 'firm' } });
      fireEvent.click(await within(editor).findByRole('button', { name: 'Save cue' }));
    };

    it.each([
      ['the line is now another one', [line('s1', null, { text: 'other' }), line('new-1', null, { order_index: 1 })]],
      ['the line is gone', [line('s9', null)]],
    ])('a cue is sent with the lines seen when the editor opened: %s', async (_name, after) => {
      const before = [line('s1', null)];
      renderPainting(before);
      fireEvent.keyDown(window, { key: 'p' });
      fireEvent.click(await screen.findByTestId('paint-s1'));
      redraw(after);
      expect(screen.getByTestId('cue-editor')).toHaveTextContent('s1 text');
      await saveNote();

      const [entries, , options] = latestStudioChapterState.handleScriptAssignEntries.mock.calls.at(-1)!;
      expect(entries.map((e: any) => e.span_ids)).toEqual([['s1']]);
      expect(options.seen).toEqual(before);
    });

    it.each(['voice', 'stage', 'cue'])('a %s paint kept from the press is sent with the lines seen then', async (tool) => {
      renderPainting([line('s1', null)]);
      if (tool === 'voice') fireEvent.click(screen.getByTestId('arm-char-1'));
      else fireEvent.keyDown(window, { key: tool === 'stage' ? 's' : 'p' });
      fireEvent.click(await screen.findByTestId('held-s1'));
      if (tool === 'cue') await saveNote();
      const extras = tool === 'cue'
        ? latestStudioChapterState.handleScriptAssignEntries.mock.calls.at(-1)?.[2]
        : latestStudioChapterState.handleScriptAssign.mock.calls.at(-1)?.[4];
      expect(extras?.seen?.[0].text).toBe('as seen');
    });

    it('a selection assigned from the toolbar is sent with the lines it was made on', async () => {
      renderPainting([line('s1', null)]);
      fireEvent.click(screen.getByTestId('arm-char-1'));
      fireEvent.click(await screen.findByTestId('selected-s1'));
      expect(latestStudioChapterState.handleScriptAssignRange.mock.calls.at(-1)?.[4]?.seen?.[0].text).toBe('as seen');
    });
  });

  it('says Saving while paints are still waiting', () => {
    mockBookDataContext();
    mockStudioChapter('c1', { assignPending: true, hasUnsavedChanges: false, scriptViewData: { chapter_id: 'c1', base_revision_id: 'rev', paragraphs: [], spans: [], render_batches: [], audio_groups: [] } });
    render(
      <MemoryRouter initialEntries={['/book/book-1/chapter/c1']}>
        <WorkspaceHarness>
          <Routes><Route path="/book/:bookId/chapter/:chapterId" element={<StatefulCast />} /></Routes>
        </WorkspaceHarness>
      </MemoryRouter>,
    );

    expect(shell.status?.saveState).toBe('saving');
  });

  it('Match Voice picks up a clicked line’s voice and arms that brush', async () => {
    renderPainting([line('s1', 'char-1')]);
    fireEvent.click(screen.getByTestId('match-s1'));
    expect(await screen.findByTestId('arm-char-1')).toHaveTextContent('char-1');
    expect(screen.getByTestId('cast-palette')).toHaveAttribute('data-tool', 'voice');
    expect(screen.getByTestId('painting-hud')).toHaveTextContent('Painting Marcus');
  });

  it('the brush size reaches the canvas', async () => {
    renderPainting([line('s1', null)]);
    fireEvent.click(screen.getByTestId('brush-paragraph'));
    expect(await screen.findByTestId('script-view')).toHaveAttribute('data-brush-size', 'paragraph');
  });

  describe('adding voices', () => {
    const guard = { id: 'guard', name: 'Guard', color: '#888888', chapter_id: 'c9', speaker_profile_name: 'Elena' };

    function renderWithSheet() {
      toasts.length = 0;
      mockBookDataContext({
        speakers: [{ id: 'sp-elena', name: 'Elena', default_profile_name: 'Elena' }],
        speakerProfiles: [{ name: 'Elena', speaker_id: 'sp-elena', variant_name: null, engine: 'xtts' }],
      });
      mockStudioChapter('c1', {
        characters: [guard],
        scriptViewData: { chapter_id: 'c1', base_revision_id: 'rev', paragraphs: [], spans: [line('s1', null)], render_batches: [], audio_groups: [] },
      });
      render(
        <MemoryRouter initialEntries={['/book/book-1/chapter/c1?chapter=c1']}>
          <Routes>
            <Route path="/book/:bookId/chapter/:chapterId" element={<StatefulCast />} />
          </Routes>
        </MemoryRouter>,
      );
      fireEvent.click(screen.getByTestId('open-add-voice'));
      // eslint-disable-next-line local/no-sync-query-after-fire-event -- fake timers stall findBy; the handler sets this state synchronously, so act() has flushed it
      return screen.getByTestId('add-voice-sheet');
    }

    it('a library voice for this chapter only creates a chapter character, reloads, and arms it', async () => {
      const { api } = await import('@/api');
      const sheet = renderWithSheet();
      fireEvent.click(within(sheet).getAllByRole('option').find((option) => option.textContent?.startsWith('Elena'))!);
      fireEvent.change(await within(sheet).findByLabelText('Name'), { target: { value: 'Innkeeper' } });
      fireEvent.click(await within(sheet).findByLabelText('This chapter only'));
      fireEvent.click(await within(sheet).findByTestId('add-to-cast'));
      await waitFor(() => expect(api.createCharacter).toHaveBeenCalledWith('book-1', 'Innkeeper', 'Elena', undefined, expect.stringMatching(/^#[0-9a-f]{6}$/i), 'c1'));
      await waitFor(() => expect(latestStudioChapterState.loadChapter).toHaveBeenCalled());
      await waitFor(() => expect(screen.getByTestId('cast-palette')).toHaveAttribute('data-tool', 'voice'));
      expect(screen.queryByTestId('add-voice-sheet')).toBeNull();
    });

    it('picking another chapter’s character arms it now and promotes only after the undo toast ends; Undo cancels', async () => {
      vi.useFakeTimers();
      try {
        const { api } = await import('@/api');
        vi.mocked(api.promoteCharacter).mockClear();
        let sheet = renderWithSheet();
        fireEvent.click(within(sheet).getByText('Guard'));
        expect(toasts.at(-1)?.message).toBe('Guard is now in the whole book');
        expect(api.promoteCharacter).not.toHaveBeenCalled();
        await act(async () => { vi.advanceTimersByTime(10000); });
        expect(api.promoteCharacter).toHaveBeenCalledWith('guard');

        cleanup();
        vi.mocked(api.promoteCharacter).mockClear();
        sheet = renderWithSheet();
        fireEvent.click(within(sheet).getByText('Guard'));
        act(() => toasts.at(-1)?.action?.onClick());
        await act(async () => { vi.advanceTimersByTime(5000); });
        expect(api.promoteCharacter).not.toHaveBeenCalled();
        expect(screen.getByTestId('cast-palette')).toHaveAttribute('data-tool', 'select');
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
