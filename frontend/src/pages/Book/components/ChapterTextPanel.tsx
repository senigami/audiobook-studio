import { useEffect, useRef, useState, type ComponentType, type RefObject } from 'react';
import { AlertTriangle, Check, Info } from 'lucide-react';
import { ResyncPreviewModal } from '@/pages/ChapterEditor/components/ResyncPreviewModal';
import { useChapterText } from '@/pages/Book/lib/useChapterText';
import type { ChapterLifecycle } from '@/pages/Book/lib/chapterLifecycle';
import { emitToast } from '@/utils/toast';
import type { Chapter } from '@/types';

/** What a control beside the text box can use. */
export interface ChapterEditorHandle {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  /** Where a message goes: in the header, so it never moves the text. */
  noticeSlot: HTMLElement | null;
  text: string;
  /** The text as last saved; the stored lines were cut from it. */
  savedText: string;
  /**
   * Saves a changed draft, showing the preview first only when voice
   * assignments would be lost. False when nothing may follow: not saved.
   */
  save: () => Promise<boolean>;
}

// Consequence-aware eyebrow wording for this editor surface only — the raw
// `ChapterLifecycle` enum ("Rendered"/"Cast") reads as text-rendering
// jargon here; readers of this panel care about "is this chapter's audio
// done" rather than the pipeline-stage name. `ChapterTable`'s status pill
// keeps the raw lifecycle value (a different surface, out of scope).
function eyebrowLabel(lifecycle: ChapterLifecycle): string {
  switch (lifecycle) {
    case 'Rendered':
      return 'Audio rendered';
    case 'Cast':
      return 'Audio in progress';
    case 'Stale':
      return 'Needs re-render';
    case 'Error':
      return 'Render error';
    case 'Ready':
      return 'Ready';
    case 'Draft':
    default:
      return 'Draft';
  }
}

interface ChapterTextPanelProps {
  chapter: Chapter | null;
  onSaved?: () => Promise<void> | void;
  /**
   * Reports whether there is an uncommitted edit to a produced chapter's
   * text (i.e. the chapter has already been Cast/Rendered/gone
   * Stale/Error and the user has unlocked + changed the text but not yet
   * committed via the resync flow). Non-produced chapters autosave, so
   * they report dirty only while a save is refused as a conflict. Used by DirectorsConsole's WriteTool
   * wrapper to gate rail-tab switches (see DirtyGuardContext.tsx).
   */
  onDirtyChange?: (dirty: boolean) => void;
  /** Whether the words in the box are saved; null while the chapter is still loading. */
  onSaveStateChange?: (state: 'saved' | 'saving' | 'unsaved' | 'error' | null) => void;
  /** A render of the whole chapter is running or waiting. */
  rendering?: boolean;
  /** Goes up when the server says this chapter changed. */
  updateTick?: number;
  /**
   * `'gated'` (default) preserves the Contents/Manuscript-stage behavior:
   * a produced chapter opens read-only behind an "Edit Text" → "Edit
   * Anyway" click-through before the textarea unlocks.
   *
   * `'immediate'` is for DirectorsConsole's Write mode
   * (design-docs/workflows/chapter-editor-modes.md §7b — "always
   * accessible, no advanced gate"): the textarea is editable the moment
   * the panel mounts, with a calm persistent info banner in place of the
   * click-through warning. The commit-time `ResyncPreviewModal` is the
   * real safety net either way.
   */
  variant?: 'gated' | 'immediate';
  /**
   * Whether to render the panel's own chapter-title heading. Defaults to
   * `true` for the Contents/Manuscript-stage usage, which has no other
   * title nearby. DirectorsConsole's Write mode passes `false` —
   * `ChapterWorkspaceHeader` (rendered once, above the whole console)
   * already shows the chapter title, so this heading duplicated it within
   * ~140px (design-critique HIG finding).
   */
  showTitle?: boolean;
  /** The chapter list is still on its way, so `chapter` is not known yet. */
  chapterLoading?: boolean;
  /** A control beside the text box (Write's paragraph Play). */
  EditorAside?: ComponentType<ChapterEditorHandle>;
}

function sentenceCount(text: string): number {
  const matches = text
    .trim()
    .match(/[^.!?]+(?:[.!?]+|$)/g);
  return matches?.filter((sentence) => sentence.trim().length > 0).length ?? 0;
}

function formatDuration(seconds?: number | null): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return '—';
  }

  if (seconds >= 3600) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return `${hours}h ${minutes}m`;
  }

  if (seconds >= 60) {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = Math.round(seconds % 60);
    return `${minutes}m ${remainingSeconds}s`;
  }

  return `${Math.round(seconds)}s`;
}

function SaveChip({ state }: { state: ReturnType<typeof useChapterText>['saveState'] }) {
  if (state === 'saving') return <span className="chapter-text-panel__chip">Saving…</span>;
  if (state === 'saved') return <span className="chapter-text-panel__chip chapter-text-panel__chip--saved">Editing, autosaved <Check size={12} aria-hidden="true" /></span>;
  if (state === 'conflict') return <span className="chapter-text-panel__chip chapter-text-panel__chip--error">Not saved: changed elsewhere</span>;
  if (state === 'error') return <span className="chapter-text-panel__chip chapter-text-panel__chip--error">Autosave failed</span>;
  return <span className="chapter-text-panel__chip">Editing</span>;
}

export function ChapterTextPanel({ chapter, onSaved, onDirtyChange, onSaveStateChange, rendering, updateTick, variant = 'gated', showTitle = true, chapterLoading = false, EditorAside }: ChapterTextPanelProps) {
  const chapterText = useChapterText(chapter, onSaved, updateTick);
  const [showUnlockWarning, setShowUnlockWarning] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [noticeSlot, setNoticeSlot] = useState<HTMLElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  // Set while the preview was opened by save(), which waits for the answer.
  const playSaveRef = useRef<((saved: boolean) => void) | null>(null);
  const [savingForPlay, setSavingForPlay] = useState(false);

  useEffect(() => () => playSaveRef.current?.(false), []);

  // A new blank chapter takes the cursor, so typing goes into the text rather
  // than to the mode shortcuts.
  useEffect(() => {
    if (variant === 'immediate' && chapter?.char_count === 0) {
      textareaRef.current?.focus();
    }
  }, [chapter?.id]);

  // A draft the server refused (conflict) is unsaved too: autosave is paused,
  // so leaving would drop it.
  useEffect(() => {
    onDirtyChange?.((chapterText.isProduced || chapterText.conflict) && chapterText.hasTextChanges);
  }, [chapterText.isProduced, chapterText.conflict, chapterText.hasTextChanges, onDirtyChange]);

  const { saveState, hasTextChanges, waitingForServer, loading: textLoading, conflict } = chapterText;
  useEffect(() => {
    if (!hasTextChanges) onSaveStateChange?.(textLoading || waitingForServer ? null : 'saved');
    else if (conflict || saveState === 'error') onSaveStateChange?.('error');
    else onSaveStateChange?.(saveState === 'saving' ? 'saving' : 'unsaved');
  }, [saveState, hasTextChanges, waitingForServer, textLoading, conflict, onSaveStateChange]);

  if (!chapter) {
    return (
      <section className="chapter-text-panel" aria-label="Chapter preview">
        <div className="chapter-text-panel__empty">{chapterLoading ? 'Loading chapter…' : 'Select a chapter to preview its manuscript.'}</div>
      </section>
    );
  }

  // Write mode (variant="immediate") never gates entry — it's always
  // effectively unlocked, per §7b. Contents/Manuscript ("gated", the
  // default) keep today's click-through unlock.
  // Unsaved words brought back from an earlier visit need their Commit and Discard.
  const effectivelyUnlocked = variant === 'immediate' || unlocked || chapterText.hasTextChanges;
  const canEditDirectly = !chapterText.isProduced || effectivelyUnlocked;
  const isUnlockedProduced = chapterText.isProduced && effectivelyUnlocked;
  const analysisChapter = chapterText.chapter ?? chapter;
  const analysisText = chapterText.text;
  const charCount = analysisText.length;
  const words = analysisText.trim() ? analysisText.trim().split(/\s+/).length : 0;
  const sentences = sentenceCount(analysisText);
  const segments = typeof analysisChapter?.total_segments_count === 'number' && analysisChapter.total_segments_count > 0
    ? analysisChapter.total_segments_count
    : null;
  const estimatedGeneration = analysisChapter?.predicted_audio_length ?? null;

  const finishPlaySave = (outcome: 'saved' | 'failed' | 'cancelled') => {
    const resolve = playSaveRef.current;
    playSaveRef.current = null;
    setSavingForPlay(false);
    setPreviewOpen(false);
    if (outcome !== 'saved') chapterText.releaseAutosave({ sendSoon: outcome === 'failed' });
    resolve?.(outcome === 'saved');
  };

  const saveForPlay = async () => {
    const state = await chapterText.holdAutosave();
    if (state !== 'changed') return state === 'unchanged';
    const preview = await chapterText.requestResyncPreview();
    // Left while it checked: the draft was saved on the way out.
    if (!chapterText.isHolding()) return false;
    if (!preview) {
      emitToast("Couldn't check what would change. Nothing was saved.", undefined, { tone: 'error' });
      chapterText.releaseAutosave({ sendSoon: true });
      return false;
    }
    if (preview.lost_assignments_count === 0) {
      const saved = await chapterText.confirmResync(false);
      if (!saved) chapterText.releaseAutosave({ sendSoon: true });
      return saved;
    }
    setSavingForPlay(true);
    setPreviewOpen(true);
    return new Promise<boolean>((resolve) => { playSaveRef.current = resolve; });
  };

  const handleCommitProduced = async () => {
    setPreviewOpen(true);
    await chapterText.requestResyncPreview();
  };

  const handleConfirmResync = async (render: boolean) => {
    if (savingForPlay) {
      finishPlaySave(await chapterText.confirmResync(false) ? 'saved' : 'failed');
      return;
    }
    const saved = await chapterText.confirmResync(render);
    if (saved) {
      setPreviewOpen(false);
      setUnlocked(false);
    }
  };

  const handleDiscard = () => {
    chapterText.setText(chapterText.chapter?.text_content ?? '');
    if (variant === 'gated') {
      setUnlocked(false);
    }
  };

  return (
    <section className="chapter-text-panel" aria-label="Chapter preview">
      <div className="chapter-text-panel__header">
        <div>
          <span className="chapter-text-panel__eyebrow">{rendering || chapter.audio_status === 'processing' ? 'Rendering' : eyebrowLabel(chapterText.lifecycle)}</span>
          {showTitle && <h2>{chapterText.chapter?.title || chapter.title}</h2>}
        </div>
        {EditorAside && <div ref={setNoticeSlot} className="chapter-text-panel__notice" />}
        {!canEditDirectly && (
          <button type="button" className="btn-ghost" onClick={() => setShowUnlockWarning(true)} data-testid="write-lock">
            Edit text
          </button>
        )}
        {chapterText.waitingForServer && (
          <span role="status" className="chapter-text-panel__chip">
            {chapter.char_count === 0
              ? 'Waiting for Studio. Keep this page open; your text saves once it answers.'
              : 'Waiting for Studio. You can edit once the chapter loads.'}
          </span>
        )}
        {canEditDirectly && !chapterText.isProduced && !chapterText.waitingForServer && <SaveChip state={chapterText.saveState} />}
      </div>

      {showUnlockWarning && !unlocked && (
        <div className="chapter-text-panel__warning" role="alert">
          <AlertTriangle size={18} />
          <p>Editing re-analyzes this chapter. Voice assignments are matched best-effort, so some may be lost.</p>
          <button type="button" className="btn-primary" onClick={() => { setUnlocked(true); setShowUnlockWarning(false); }}>
            Edit anyway
          </button>
          <button type="button" className="btn-ghost" onClick={() => setShowUnlockWarning(false)}>
            Cancel
          </button>
        </div>
      )}

      {isUnlockedProduced && (
        variant === 'immediate' ? chapterText.hasTextChanges && (
          <div className="chapter-text-panel__info-banner" role="status">
            <Info size={16} aria-hidden="true" />
            <p>Editing the full source. Committing re-syncs voice assignments; you'll preview what's kept before anything changes.</p>
          </div>
        ) : (
          <div className="chapter-text-panel__unlock-strip">
            Changes aren't saved until you commit them.
          </div>
        )
      )}

      {canEditDirectly ? (
        <div className={EditorAside ? 'chapter-text-panel__editor chapter-text-panel__editor--aside' : 'chapter-text-panel__editor'}>
        {EditorAside && <EditorAside textareaRef={textareaRef} noticeSlot={noticeSlot} text={chapterText.text} savedText={chapterText.chapter?.text_content ?? ''} save={saveForPlay} />}
        <textarea
          ref={textareaRef}
          aria-label="Chapter manuscript text"
          value={chapterText.text}
          onChange={(event) => chapterText.setText(event.target.value)}
          // A blank chapter takes typing straight away; others stay focusable until loaded.
          readOnly={chapterText.loading && chapter.char_count !== 0}
          className="chapter-text-panel__textarea"
          placeholder="Start typing your chapter text here…"
        />
        </div>
      ) : (
          <pre className="chapter-text-panel__preview">{chapterText.text}</pre>
      )}

      <div className="chapter-text-panel__analysis">
        <div className="chapter-text-panel__analysis-label">
          <Info size={12} />
          <span>Analysis</span>
        </div>

        {[
          { label: 'Chars', value: charCount.toLocaleString() },
          { label: 'Words', value: words.toLocaleString() },
          { label: 'Sentences', value: sentences.toLocaleString() },
          ...(segments != null ? [{ label: 'Segments', value: segments.toLocaleString() }] : []),
        ].map(({ label, value }) => (
          <div key={label} className="chapter-text-panel__analysis-stat">
            <span className="chapter-text-panel__analysis-value">{value}</span>
            <span className="chapter-text-panel__analysis-label-text">{label}</span>
          </div>
        ))}

        {estimatedGeneration != null && (
          <>
            <div className="chapter-text-panel__analysis-divider" />
            <div className="chapter-text-panel__analysis-stat">
              <span className="chapter-text-panel__analysis-value chapter-text-panel__analysis-value--accent">
                {formatDuration(estimatedGeneration)}
              </span>
              <span className="chapter-text-panel__analysis-label-text">Est. render</span>
            </div>
          </>
        )}
      </div>

      {isUnlockedProduced && (variant === 'gated' || chapterText.hasTextChanges) && (
        <div className="chapter-text-panel__footer">
          <button
            type="button"
            className="btn-ghost"
            onClick={handleDiscard}
            disabled={!chapterText.hasTextChanges || chapterText.previewLoading || chapterText.resyncing}
          >
            Discard
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => void handleCommitProduced()}
            disabled={!chapterText.hasTextChanges || chapterText.previewLoading || chapterText.resyncing}
          >
            Commit changes
          </button>
        </div>
      )}

      <ResyncPreviewModal
        isOpen={previewOpen}
        data={chapterText.previewData}
        onConfirm={() => void handleConfirmResync(true)}
        onApply={savingForPlay ? undefined : () => void handleConfirmResync(false)}
        confirmLabel={savingForPlay ? 'Commit and Play' : undefined}
        onCancel={() => (savingForPlay ? finishPlaySave('cancelled') : setPreviewOpen(false))}
        loading={chapterText.previewLoading || chapterText.resyncing}
      />
    </section>
  );
}
