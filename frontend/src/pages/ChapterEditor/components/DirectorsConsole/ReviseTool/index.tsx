import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle, LoaderCircle, Pause, PenLine, Play, Scissors } from 'lucide-react';
import type { DirectorsTool } from '../types';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import { api } from '@/api';
import type { ScriptSpan } from '@/types';
import { withIdentityColors } from '@/utils/characterColors';
import { castGlyphsForSpan } from '@/pages/ChapterEditor/components/AnnotationGutter/castGlyphs';
import { useDirtyGuard } from '../DirtyGuardContext';
import { InspectorContent, useWorkspaceStatus } from '../WorkspaceContext';
import { ChapterLines } from '../ChapterLines';
import { useChapterScript } from '../useChapterScript';
import { useLinePreview, type LinePreviewState } from '../useLinePreview';
import { isPlayLineKey } from '../lineAudio';
import { isSpokenLine } from '@/pages/ChapterEditor/audiobookRendering';
import { findSplitOffset } from './SegmentSplitter';
import { toCodePointOffset } from '@/utils/codePoints';

// A 409 carries the server's reason, written for the person.
function refusalOr(error: unknown, fallback: string): string {
  const { status, message } = (error ?? {}) as { status?: number; message?: string };
  return status === 409 && message ? message : fallback;
}

// The engine's synthesis buffer (chapter-editor-modes.md §7, ~500 chars for
// XTTS). The server derives a per-engine limit from the plugin manifest, but
// no chapter payload carries it to the browser yet.
const ENGINE_CHAR_LIMIT = 500;

// A line's trailing whitespace carries its paragraph break; the editor shows
// the words only and the break is put back on save.
function trailingSpace(text: string): string {
  return /\s*$/.exec(text)?.[0] ?? '';
}

function excerpt(text: string, words = 8): string {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  return parts.length > words ? `${parts.slice(0, words).join(' ')}…` : parts.join(' ');
}

function PlayIcon({ state }: { state: LinePreviewState }) {
  if (state === 'rendering') return <LoaderCircle size={16} aria-hidden="true" className="animate-spin" />;
  return state === 'playing'
    ? <Pause size={16} fill="currentColor" aria-hidden="true" />
    : <Play size={16} fill="currentColor" aria-hidden="true" />;
}

/**
 * Revise mode: fix a line in place. Clicking a line (or Enter on it) opens
 * an inline editor with Done and Cancel; Done saves only that line's text,
 * so every other line keeps its voice, its performance data and its audio,
 * and re-renders just that line. A line over the engine's buffer is split
 * in two at a sentence boundary near its middle through the split endpoint;
 * both halves keep the voice. With no clean boundary it is saved whole and
 * marked as running long, and the inspector can still split a long line.
 *
 * Every spoken line has a Play button; Play in the open editor (or
 * Option+Space) saves, renders that line if it has to and plays it, with the
 * editor still open.
 *
 * While a line is open, the other lines are out of the keyboard order and
 * ignore clicks, so an edit is never abandoned by a stray click.
 */
const ReviseToolBody: React.FC = () => {
  const { bookId, characters: bookCharacters = [], reload: reloadBook } = useBookDataContext();
  const { setDirty } = useDirtyGuard();
  // The chapter route is the one source (#583); no ?chapter=, no fallback.
  const { chapterId: routeChapterId } = useParams<{ chapterId?: string }>();
  const resolvedChapterId = routeChapterId || null;

  const { script, setScript, loading, waiting, reload } = useChapterScript(resolvedChapterId);
  const characters = useMemo(() => withIdentityColors(bookCharacters), [bookCharacters]);
  const charById = useMemo(() => new Map(characters.map((char) => [char.id, char])), [characters]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');
  const [saving, setSaving] = useState<false | 'done' | 'play'>(false);
  // The line to focus once its editor has closed under the keyboard.
  const focusAfterCloseRef = useRef<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [splittingId, setSplittingId] = useState<string | null>(null);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [pendingSplit, setPendingSplit] = useState<{ id: string; ids: string[] } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const preview = useLinePreview({ bookId, chapterId: resolvedChapterId, reload });

  const spans = useMemo(() => script?.spans ?? [], [script]);
  const editingSpan = editingId ? spans.find((span) => span.id === editingId) ?? null : null;
  const lineNumberById = useMemo(
    () => new Map(spans.filter(isSpokenLine).map((span, index) => [span.id, index + 1])),
    [spans],
  );
  useWorkspaceStatus({
    lines: script?.spans.length,
    saveState: saving ? 'saving' : editingSpan && draftText !== editingSpan.text.trimEnd() ? 'unsaved' : 'saved',
  });

  useEffect(() => {
    setEditingId(null);
    setDraftText('');
    setSaveError(null);
    setPendingSplit(null);
    setFocusedId(null);
  }, [resolvedChapterId]);

  // An open edit that differs from the saved text is unsaved work.
  useEffect(() => {
    if (!editingSpan) {
      setDirty(false);
      return;
    }
    setDirty(draftText !== editingSpan.text.trimEnd(), 'Unsaved line edit');
  }, [editingSpan, draftText, setDirty]);

  useEffect(() => {
    if (!editingId) return;
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editingId]);

  useEffect(() => {
    const id = focusAfterCloseRef.current;
    if (!id || editingId) return;
    const line = document.querySelector<HTMLElement>(`[data-testid="line-${id}"]`);
    if (!line) return;
    focusAfterCloseRef.current = null;
    line.focus();
  }, [script, editingId]);

  const startEdit = useCallback((span: ScriptSpan) => {
    if (saving || editingId) return;
    setEditingId(span.id);
    setDraftText(span.text.trimEnd());
    setSaveError(null);
  }, [saving, editingId]);

  const cancelEdit = () => {
    focusAfterCloseRef.current = editingId;
    if (pendingSplit) { void reload(); setPendingSplit(null); }
    setEditingId(null);
    setDraftText('');
    setSaveError(null);
  };

  const replaceSpan = (id: string, patch: Partial<ScriptSpan>) => {
    setScript((current) => current && ({
      ...current,
      spans: current.spans.map((span) => (span.id === id ? { ...span, ...patch } : span)),
    }));
  };

  // Splits a saved line of `text` at the UTF-16 index `offset` and re-renders
  // both halves. The new lines come from the server, so the script is
  // reloaded rather than guessed.
  const splitLine = async (id: string, text: string, offset: number, render = true) => {
    let ids = pendingSplit?.id === id ? pendingSplit.ids : null;
    if (!ids) {
      const result = await api.splitSegment(id, toCodePointOffset(text, offset));
      ids = (result.segments ?? []).map((segment) => segment.id);
      setPendingSplit({ id, ids });
    }
    if (render && ids.length > 0) await api.generateSegments(ids);
    setPendingSplit(null);
    await reload();
    return ids;
  };

  const draftLine = (span: ScriptSpan) => {
    const newText = draftText.trimEnd() + trailingSpace(span.text);
    return {
      newText,
      splitOffset: newText.length > ENGINE_CHAR_LIMIT ? findSplitOffset(newText, ENGINE_CHAR_LIMIT) : null,
    };
  };

  // Text only: the line keeps its character, voice and performance data.
  const saveText = async (id: string, newText: string) => {
    await api.updateSegment(id, { text_content: newText, audio_status: 'unprocessed' });
    replaceSpan(id, { text: newText, status: 'unprocessed' });
    // The server recounts the chapter's words and characters with the edit;
    // the book header and Contents read them from the book data.
    void reloadBook();
  };

  const closeEditor = () => {
    setEditingId(null);
    setDraftText('');
  };

  const commitEdit = async () => {
    if (!editingSpan) return;
    const id = editingSpan.id;
    const { newText, splitOffset } = draftLine(editingSpan);
    // Nothing changed and nothing to split: close without touching the audio.
    if (newText === editingSpan.text && splitOffset === null) {
      cancelEdit();
      return;
    }
    // The buttons are disabled while saving; focus on one would fall to the
    // page, where a letter switches mode.
    textareaRef.current?.focus();
    focusAfterCloseRef.current = null;
    setSaving('done');
    setSaveError(null);
    try {
      if (!pendingSplit && newText !== editingSpan.text) await saveText(id, newText);
      if (splitOffset !== null) focusAfterCloseRef.current = (await splitLine(id, newText, splitOffset))[0] ?? null;
      else await api.generateSegments([id]);
      focusAfterCloseRef.current ??= id;
      closeEditor();
    } catch (error) {
      console.error('Failed to save line edit', error);
      setSaveError(refusalOr(error, 'Save failed. Try again.'));
    } finally {
      setSaving(false);
    }
  };

  // Play in the open editor. A line that has to be split is no longer one line,
  // so its editor closes and the pieces play in order.
  const playEditedLine = async () => {
    textareaRef.current?.focus();
    if (!editingSpan || saving || !draftText.trim()) return;
    const id = editingSpan.id;
    const { newText, splitOffset } = draftLine(editingSpan);
    const state = preview.stateOf(id);
    if (state === 'rendering' || state === 'playing') {
      preview.stop();
      return;
    }
    if (newText === editingSpan.text && splitOffset === null) {
      void preview.play([id]);
      return;
    }
    setSaving('play');
    setSaveError(null);
    let ids = [id];
    try {
      if (!pendingSplit && newText !== editingSpan.text) await saveText(id, newText);
      if (splitOffset !== null) {
        ids = await splitLine(id, newText, splitOffset, false);
        focusAfterCloseRef.current = ids[0] ?? null;
        closeEditor();
      }
    } catch (error) {
      console.error('Failed to save line edit', error);
      setSaveError(refusalOr(error, 'Save failed. Try again.'));
      return;
    } finally {
      setSaving(false);
    }
    // Typed on while it saved: what would play is no longer what is written.
    const typed = textareaRef.current?.value;
    if (typed !== undefined && typed.trimEnd() !== newText.trimEnd()) return;
    void preview.play(ids);
  };

  const handlePlayKey = (event: React.KeyboardEvent) => {
    if (!isPlayLineKey(event)) return;
    event.preventDefault();
    event.stopPropagation();
    // A held key would start and stop it over and over.
    if (event.repeat) return;
    if (editingId) void playEditedLine();
    else if (focusedId) void preview.play([focusedId]);
  };

  const handleSplitFocused = async (span: ScriptSpan, offset: number) => {
    setSplittingId(span.id);
    setSplitError(null);
    try {
      await splitLine(span.id, span.text, offset);
      setFocusedId(null);
    } catch (error) {
      console.error('Failed to split line', error);
      setSplitError(refusalOr(error, 'Split failed. Try again.'));
    } finally {
      setSplittingId(null);
    }
  };

  const handleTextareaKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!saving) cancelEdit();
      return;
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      if (!saving && draftText.trim()) void commitEdit();
    }
  };

  const isNavigable = useCallback((span: ScriptSpan) => !editingId || span.id === editingId, [editingId]);

  const renderEditor = (span: ScriptSpan) => {
    if (span.id !== editingId) return null;
    const over = draftText.length > ENGINE_CHAR_LIMIT;
    const willSplit = over && findSplitOffset(draftText, ENGINE_CHAR_LIMIT) !== null;
    const state = preview.stateOf(span.id);
    const changed = draftText.trimEnd() !== span.text.trimEnd();
    let status = span.status === 'rendered' && !preview.isMissing(span) ? 'Ready to play' : 'Not rendered. Play renders it first.';
    if (changed) status = 'Changed. Play renders it first.';
    else if (state === 'rendering') status = 'Rendering this line…';
    else if (state === 'playing') status = 'Playing';
    return (
      <div className="revise-editor">
        <textarea
          ref={textareaRef}
          className="revise-editor__field"
          value={draftText}
          onChange={(event) => {
            preview.stopLine(span.id);
            setDraftText(event.target.value);
          }}
          onKeyDown={handleTextareaKeyDown}
          // Not disabled: that would drop the focus. Play leaves it writable, so
          // typing goes on into the line.
          readOnly={Boolean(pendingSplit) || saving === 'done' || (saving === 'play' && willSplit)}
          aria-busy={Boolean(saving)}
          aria-label="Edit line text"
          rows={Math.max(2, draftText.split('\n').reduce((rows, part) => rows + Math.max(1, Math.ceil(part.length / 64)), 0))}
        />
        {over && (
          <p className="revise-editor__note">
            <AlertTriangle size={12} aria-hidden="true" />
            {willSplit
              ? 'This line is longer than the engine reads at once; Done splits it in two at a sentence break.'
              : 'This line is longer than the engine reads at once and has no clean break; it will run long.'}
          </p>
        )}
        <div className="revise-editor__actions">
          {/* Messages share the status's place, so the lines below never move. */}
          {saveError || state === 'error'
            ? <span className="revise-editor__status revise-editor__status--error" role="alert">{saveError || preview.errorMessage}</span>
            : <span className="revise-editor__status" role="status">{status}</span>}
          <button type="button" className="inspector-btn inspector-btn--plain" onClick={cancelEdit} disabled={Boolean(saving)}>
            Cancel
          </button>
          <button
            type="button"
            className="inspector-btn inspector-btn--accent"
            onClick={() => void commitEdit()}
            disabled={Boolean(saving) || draftText.trim().length === 0}
          >
            {saving ? 'Saving…' : 'Done'}
          </button>
          <button
            type="button"
            className="inspector-btn inspector-btn--filled"
            onClick={() => void playEditedLine()}
            disabled={Boolean(saving) || draftText.trim().length === 0}
            aria-keyshortcuts="Alt+Space"
          >
            {state === 'rendering' ? 'Rendering…' : state === 'playing' ? 'Pause' : 'Play'}
          </button>
        </div>
      </div>
    );
  };

  const renderTrailing = (span: ScriptSpan) => (span.text.length > ENGINE_CHAR_LIMIT ? (
    <span className="revise-long-badge" title={`Longer than the engine's ~${ENGINE_CHAR_LIMIT} character buffer`} aria-label="Runs long">
      <AlertTriangle size={12} aria-hidden="true" />
    </span>
  ) : null);

  const renderLeading = (span: ScriptSpan, tabIndex: 0 | -1) => {
    const number = lineNumberById.get(span.id);
    if (!number) return null;
    const state = preview.stateOf(span.id);
    const verb = state === 'rendering' ? 'Rendering' : state === 'playing' ? 'Pause' : 'Play';
    return (
      <button
        type="button"
        className={`line-play${state === 'idle' ? '' : ' line-play--active'}`}
        tabIndex={tabIndex}
        aria-label={`${verb} line ${number}`}
        onFocus={() => setFocusedId(span.id)}
        onClick={() => void preview.play([span.id])}
      >
        <PlayIcon state={state} />
      </button>
    );
  };

  const speakerOf = (span: ScriptSpan) => (span.character_id ? charById.get(span.character_id)?.name ?? 'Character' : 'Narrator');
  const selectedSpan = editingSpan ?? (focusedId ? spans.find((span) => span.id === focusedId) ?? null : null);
  const selectedSplitOffset = selectedSpan && !editingSpan && selectedSpan.text.length > ENGINE_CHAR_LIMIT
    ? findSplitOffset(selectedSpan.text, ENGINE_CHAR_LIMIT)
    : null;

  return (
    <div className="revise-tool" data-testid="revise-tool" onKeyDownCapture={handlePlayKey}>
      {waiting && !script ? (
        <p className="listen-tool__empty" role="status">Waiting for Studio. The chapter shows once it answers.</p>
      ) : loading && !script ? (
        <p className="listen-tool__empty">Loading the chapter…</p>
      ) : spans.length === 0 || !script ? (
        <p className="listen-tool__empty">This chapter has no text yet.</p>
      ) : (
        <ChapterLines
          script={script}
          characters={characters}
          label="Chapter text. Arrow keys move between lines; Enter edits the line."
          activeSpanId={spans.find((span) => preview.stateOf(span.id) === 'playing')?.id ?? null}
          isNavigable={isNavigable}
          onActivate={startEdit}
          glyphsFor={(span) => castGlyphsForSpan(span)}
          renderEditor={renderEditor}
          renderTrailing={(span) => (
            <>
              {renderTrailing(span)}
              {preview.stateOf(span.id) === 'error' && (
                <span className="chapter-lines__error" role="alert">{preview.errorMessage}</span>
              )}
            </>
          )}
          renderLeading={renderLeading}
          lineLabel={(span) => `Edit: ${excerpt(span.text)}`}
          onFocusLine={(span) => setFocusedId(span.id)}
          testId="revise-text-view"
        />
      )}

      <InspectorContent>
        <div className="listen-inspector" data-testid="revise-inspector">
          <p className="listen-inspector__hint">Click a line to fix a word. Voices on unchanged text stay put.</p>
          {editingSpan && (
            <p className="listen-inspector__hint">Play or ⌥Space lets you hear this line. Done saves and re-renders only this line. Esc cancels; ⌘↩ saves.</p>
          )}
          {selectedSpan && (
            <>
              <h2 className="workspace-inspector__caption">{editingSpan ? 'Editing' : 'Selected line'}</h2>
              <div className="listen-now">
                <PenLine size={14} aria-hidden="true" className="listen-now__icon" />
                <div className="listen-now__text">
                  <span className="listen-now__title">{speakerOf(selectedSpan)}</span>
                  <span className="listen-now__subtitle">{selectedSpan.text.trim().length} characters</span>
                </div>
              </div>
              {/* The line itself, so the inspector shows what is selected (M3). */}
              <blockquote className="revise-selected__text" data-testid="revise-selected-text">
                {excerpt(selectedSpan.text, 40)}
              </blockquote>
            </>
          )}
          {selectedSpan && !editingSpan && selectedSpan.text.length > ENGINE_CHAR_LIMIT && (
            <div className="revise-split" data-testid="revise-split">
              <p className="listen-inspector__hint">
                This line is longer than the engine reads at once (~{ENGINE_CHAR_LIMIT} characters).
                {selectedSplitOffset === null ? ' It has no clean sentence break to split at.' : ''}
              </p>
              {selectedSplitOffset !== null && (
                <button
                  type="button"
                  className="inspector-btn"
                  onClick={() => void handleSplitFocused(selectedSpan, selectedSplitOffset)}
                  disabled={splittingId !== null}
                >
                  <Scissors size={13} aria-hidden="true" />
                  {splittingId ? 'Splitting…' : 'Split in two'}
                </button>
              )}
              {splitError && <p className="listen-inspector__error" role="alert">{splitError}</p>}
            </div>
          )}
        </div>
      </InspectorContent>
    </div>
  );
};

export const ReviseTool: DirectorsTool = {
  id: 'revise',
  label: 'Revise',
  icon: PenLine,
  component: ReviseToolBody,
  demoPlaceholder: false,
};
