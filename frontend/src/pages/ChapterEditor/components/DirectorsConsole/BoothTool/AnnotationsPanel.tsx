import { useState, useEffect } from 'react';
import { useAnnotations, saveAnnotation, deleteAnnotation } from '@/store/annotations';

/**
 * Listen's notes, shown in the inspector: the saved notes as an inset list
 * (click one to jump to its line) and a note field for the current line.
 * Notes live in `@/store/annotations` (this browser's storage, no server).
 */
export interface AnnotationsPanelProps {
  chapterId: string | null;
  activeSegmentId: string | null;
  onSeekToSegment: (segmentId: string) => void;
  /** Line number (1-based) by line id, so a note never shows a raw id. */
  lineNumberById: Map<string, number>;
}

export function AnnotationsPanel({
  chapterId,
  activeSegmentId,
  onSeekToSegment,
  lineNumberById,
}: AnnotationsPanelProps) {
  const annotations = useAnnotations(chapterId || '');
  const [noteText, setNoteText] = useState('');
  // Pinned target for the note currently being composed. Distinct from
  // `activeSegmentId` (which is playback-driven and changes every few
  // seconds) so that typing a note doesn't get wiped out or re-targeted
  // mid-sentence by the karaoke playhead moving on. Set on textarea
  // focus/first keystroke; cleared on save, cancel, or blur-with-empty-text.
  const [notingSegmentId, setNotingSegmentId] = useState<string | null>(null);

  const segmentOrdinal = (segmentId: string | null): number | null => {
    if (!segmentId) return null;
    return lineNumberById.get(segmentId) ?? null;
  };

  // Find the note for the currently active (playback) segment — used only to
  // seed `noteText` while no note is pinned.
  const activeSegmentAnnotation = annotations.find(
    (a) => a.segmentId === activeSegmentId && a.chapterId === chapterId
  );

  useEffect(() => {
    // While a note is pinned, the active segment moving on (playback) must
    // NOT overwrite what the user is typing — that's the bug this pin exists
    // to fix. Only sync from storage when nothing is pinned.
    if (notingSegmentId) return;
    setNoteText(activeSegmentAnnotation?.notes || '');
  }, [activeSegmentId, activeSegmentAnnotation?.notes, notingSegmentId]);

  const pinNotingSegment = () => {
    if (!notingSegmentId && activeSegmentId) {
      setNotingSegmentId(activeSegmentId);
    }
  };

  const handleFocus = () => {
    pinNotingSegment();
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    // First-keystroke fallback in case focus wasn't the trigger (e.g. paste
    // via a programmatic focus that skipped the focus event in some browsers).
    pinNotingSegment();
    setNoteText(e.target.value);
  };

  const handleBlur = () => {
    if (!noteText.trim()) {
      setNotingSegmentId(null);
    }
  };

  const notingTargetId = notingSegmentId ?? activeSegmentId;

  const handleSave = () => {
    if (!chapterId || !notingTargetId) return;
    saveAnnotation(chapterId, notingTargetId, noteText.trim());
    setNotingSegmentId(null);
  };

  const handleCancel = () => {
    setNoteText(activeSegmentAnnotation?.notes || '');
    setNotingSegmentId(null);
  };

  const handleDelete = (segmentId: string) => {
    if (!chapterId) return;
    deleteAnnotation(chapterId, segmentId);
  };

  return (
    <section className="listen-notes" aria-label="Notes">
      <h3 className="workspace-inspector__caption">Notes</h3>
      {annotations.length === 0 ? (
        <p className="listen-inspector__hint">Notes you leave while listening appear here.</p>
      ) : (
        <ul className="listen-list">
          {annotations.map((anno) => (
            <li key={anno.segmentId} className="listen-list__row">
              <button type="button" className="listen-list__main" onClick={() => onSeekToSegment(anno.segmentId)}>
                <span className="listen-list__title">Line {segmentOrdinal(anno.segmentId) ?? '?'}</span>
                <span className="listen-list__subtitle listen-list__subtitle--wrap">{anno.notes}</span>
              </button>
              <button
                type="button"
                className="listen-list__trailing-btn"
                onClick={() => handleDelete(anno.segmentId)}
                aria-label={`Delete note on line ${segmentOrdinal(anno.segmentId) ?? ''}`.trim()}
                title="Delete note"
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}

      {activeSegmentId ? (
        <div className="listen-notes__editor">
          <label className="listen-notes__label" htmlFor="listen-note-field">
            {notingSegmentId ? 'Note for line' : 'Note on line'} {segmentOrdinal(notingTargetId) ?? '?'}
          </label>
          <textarea
            id="listen-note-field"
            className="listen-notes__field"
            value={noteText}
            onFocus={handleFocus}
            onChange={handleChange}
            onBlur={handleBlur}
            placeholder="Add a note for this line"
            rows={3}
          />
          <div className="listen-notes__actions">
            <button type="button" className="inspector-btn" onClick={handleSave} disabled={!noteText.trim()}>
              Save note
            </button>
            {notingSegmentId && (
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
