import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle, PenLine, Scissors } from 'lucide-react';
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
import { findSplitOffset } from './SegmentSplitter';
import { toCodePointOffset } from '@/utils/codePoints';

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

/**
 * Revise mode: fix a line in place. Clicking a line (or Enter on it) opens
 * an inline editor with Done and Cancel; Done saves only that line's text,
 * so every other line keeps its voice, its performance data and its audio,
 * and re-renders just that line. A line over the engine's buffer is split
 * in two at a sentence boundary near its middle through the split endpoint;
 * both halves keep the voice. With no clean boundary it is saved whole and
 * marked as running long, and the inspector can still split a long line.
 *
 * While a line is open, the other lines are out of the keyboard order and
 * ignore clicks, so an edit is never abandoned by a stray click.
 */
const ReviseToolBody: React.FC = () => {
  const { characters: bookCharacters = [], reload: reloadBook } = useBookDataContext();
  const { setDirty } = useDirtyGuard();
  // The chapter route is the one source (#583); no ?chapter=, no fallback.
  const { chapterId: routeChapterId } = useParams<{ chapterId?: string }>();
  const resolvedChapterId = routeChapterId || null;

  const { script, setScript, loading, reload } = useChapterScript(resolvedChapterId);
  const characters = useMemo(() => withIdentityColors(bookCharacters), [bookCharacters]);
  const charById = useMemo(() => new Map(characters.map((char) => [char.id, char])), [characters]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [splittingId, setSplittingId] = useState<string | null>(null);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [pendingSplit, setPendingSplit] = useState<{ id: string; ids: string[] } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const spans = useMemo(() => script?.spans ?? [], [script]);
  const editingSpan = editingId ? spans.find((span) => span.id === editingId) ?? null : null;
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

  const startEdit = useCallback((span: ScriptSpan) => {
    if (saving || editingId) return;
    setEditingId(span.id);
    setDraftText(span.text.trimEnd());
    setSaveError(null);
  }, [saving, editingId]);

  const cancelEdit = () => {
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
  const splitLine = async (id: string, text: string, offset: number) => {
    let ids = pendingSplit?.id === id ? pendingSplit.ids : null;
    if (!ids) {
      const result = await api.splitSegment(id, toCodePointOffset(text, offset));
      ids = (result.segments ?? []).map((segment) => segment.id);
      setPendingSplit({ id, ids });
    }
    if (ids.length > 0) await api.generateSegments(ids);
    setPendingSplit(null);
    await reload();
  };

  const commitEdit = async () => {
    if (!editingSpan) return;
    const id = editingSpan.id;
    const newText = draftText.trimEnd() + trailingSpace(editingSpan.text);
    const splitOffset = newText.length > ENGINE_CHAR_LIMIT ? findSplitOffset(newText, ENGINE_CHAR_LIMIT) : null;
    // Nothing changed and nothing to split: close without touching the audio.
    if (newText === editingSpan.text && splitOffset === null) {
      cancelEdit();
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      // Text only: the line keeps its character, voice and performance data.
      if (!pendingSplit && newText !== editingSpan.text) {
        await api.updateSegment(id, { text_content: newText, audio_status: 'unprocessed' });
        replaceSpan(id, { text: newText, status: 'unprocessed' });
        // The server recounts the chapter's words and characters with the
        // edit; the book header and Contents read them from the book data.
        void reloadBook();
      }
      if (splitOffset !== null) await splitLine(id, newText, splitOffset);
      else await api.generateSegments([id]);
      setEditingId(null);
      setDraftText('');
    } catch (error) {
      console.error('Failed to save line edit', error);
      setSaveError('Save failed. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleSplitFocused = async (span: ScriptSpan, offset: number) => {
    setSplittingId(span.id);
    setSplitError(null);
    try {
      await splitLine(span.id, span.text, offset);
      setFocusedId(null);
    } catch (error) {
      console.error('Failed to split line', error);
      setSplitError('Split failed. Try again.');
    } finally {
      setSplittingId(null);
    }
  };

  const handleTextareaKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancelEdit();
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
    return (
      <div className="revise-editor">
        <textarea
          ref={textareaRef}
          className="revise-editor__field"
          value={draftText}
          onChange={(event) => setDraftText(event.target.value)}
          onKeyDown={handleTextareaKeyDown}
          disabled={saving || Boolean(pendingSplit)}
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
        {saveError && <p className="revise-editor__error" role="alert">{saveError}</p>}
        <div className="revise-editor__actions">
          <button type="button" className="inspector-btn inspector-btn--plain" onClick={cancelEdit} disabled={saving}>
            Cancel
          </button>
          <button
            type="button"
            className="inspector-btn inspector-btn--accent"
            onClick={() => void commitEdit()}
            disabled={saving || draftText.trim().length === 0}
          >
            {saving ? 'Saving…' : 'Done'}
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

  const speakerOf = (span: ScriptSpan) => (span.character_id ? charById.get(span.character_id)?.name ?? 'Character' : 'Narrator');
  const selectedSpan = editingSpan ?? (focusedId ? spans.find((span) => span.id === focusedId) ?? null : null);
  const selectedSplitOffset = selectedSpan && !editingSpan && selectedSpan.text.length > ENGINE_CHAR_LIMIT
    ? findSplitOffset(selectedSpan.text, ENGINE_CHAR_LIMIT)
    : null;

  return (
    <div className="revise-tool" data-testid="revise-tool">
      {loading && !script ? (
        <p className="listen-tool__empty">Loading the chapter…</p>
      ) : spans.length === 0 || !script ? (
        <p className="listen-tool__empty">This chapter has no text yet.</p>
      ) : (
        <ChapterLines
          script={script}
          characters={characters}
          label="Chapter text. Arrow keys move between lines; Enter edits the line."
          isNavigable={isNavigable}
          onActivate={startEdit}
          glyphsFor={(span) => castGlyphsForSpan(span)}
          renderEditor={renderEditor}
          renderTrailing={renderTrailing}
          lineLabel={(span) => `Edit: ${excerpt(span.text)}`}
          onFocusLine={(span) => setFocusedId(span.id)}
          testId="revise-text-view"
        />
      )}

      <InspectorContent>
        <div className="listen-inspector" data-testid="revise-inspector">
          <p className="listen-inspector__hint">Click a line to fix a word. Voices on unchanged text stay put.</p>
          {editingSpan && (
            <p className="listen-inspector__hint">Done saves and re-renders only this line. Esc cancels; ⌘↩ saves.</p>
          )}
          {selectedSpan && (
            <>
              <h3 className="workspace-inspector__caption">{editingSpan ? 'Editing' : 'Selected line'}</h3>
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
