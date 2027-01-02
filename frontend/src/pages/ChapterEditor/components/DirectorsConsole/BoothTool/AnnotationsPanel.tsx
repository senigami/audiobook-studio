import { useState } from 'react';

/**
 * Listen's inspector half of notes: the session pins and the field a note is
 * written in for the current line. A note keeps its line and the time it was
 * started at. Saved notes are shown beside the text by NotesMargin.
 */
export interface AnnotationsPanelProps {
  pinnedRows?: React.ReactNode;
  /** Why the last load or save failed, in words for the listener. */
  error?: string | null;
  activeSegmentId: string | null;
  /** Seconds into the chapter audio right now; null when no chapter audio is loaded. */
  currentPosition?: number | null;
  onAddNote: (segmentId: string, text: string, positionSeconds: number | null) => Promise<boolean>;
  /** Line number (1-based) by line id, so a note never shows a raw id. */
  lineNumberById: Map<string, number>;
}

export function clockTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

export function AnnotationsPanel({
  pinnedRows,
  error,
  activeSegmentId,
  currentPosition = null,
  onAddNote,
  lineNumberById,
}: AnnotationsPanelProps) {
  const [noteText, setNoteText] = useState('');
  // The line and time the note being written belongs to. Playback moves the
  // active line on every few seconds; a note keeps the line and time it was
  // started at. Set on focus or first keystroke; cleared on save, cancel, or
  // blur with nothing typed.
  const [noting, setNoting] = useState<{ segmentId: string; position: number | null } | null>(null);
  const [busy, setBusy] = useState(false);

  const lineNumber = (segmentId: string | null): number | null =>
    (segmentId ? lineNumberById.get(segmentId) ?? null : null);

  const pinNoting = () => {
    if (!noting && activeSegmentId) setNoting({ segmentId: activeSegmentId, position: currentPosition });
  };

  const handleBlur = () => {
    if (!noteText.trim()) setNoting(null);
  };

  const target = noting ?? (activeSegmentId ? { segmentId: activeSegmentId, position: currentPosition } : null);

  const handleSave = async () => {
    if (!target || !noteText.trim()) return;
    setBusy(true);
    const saved = await onAddNote(target.segmentId, noteText.trim(), target.position);
    setBusy(false);
    if (!saved) return;
    setNoteText('');
    setNoting(null);
  };

  const handleCancel = () => {
    setNoteText('');
    setNoting(null);
  };

  return (
    <section className="listen-notes" aria-label="Notes">
      <ul className="listen-list" data-testid="pin-list">
        {pinnedRows}
      </ul>
      {error ? <p className="listen-inspector__error" role="status">{error}</p> : null}

      {activeSegmentId || noting ? (
        <div className="listen-notes__editor">
          <label className="listen-notes__label" htmlFor="listen-note-field">
            {noting ? 'Note for line' : 'Note on line'} {lineNumber(target?.segmentId ?? null) ?? '?'}
            {noting && noting.position !== null ? ` at ${clockTime(noting.position)}` : ''}
          </label>
          <textarea
            id="listen-note-field"
            className="listen-notes__field"
            value={noteText}
            onFocus={pinNoting}
            onChange={(event) => {
              // A paste can arrive without a focus event first.
              pinNoting();
              setNoteText(event.target.value);
            }}
            onBlur={handleBlur}
            placeholder="Add a note for this line"
            rows={3}
          />
          <div className="listen-notes__actions">
            <button type="button" className="inspector-btn" onClick={() => void handleSave()} disabled={busy || !noteText.trim()}>
              Save note
            </button>
            {noting && (
              <button type="button" className="inspector-btn inspector-btn--plain" onClick={handleCancel}>
                Cancel
              </button>
            )}
          </div>
        </div>
      ) : (
        <p className="listen-inspector__hint">Click a line to add a note.</p>
      )}
    </section>
  );
}
