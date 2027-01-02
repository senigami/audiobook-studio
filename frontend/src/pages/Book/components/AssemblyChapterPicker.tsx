import { useEffect, useRef, type ReactNode } from 'react';
import { CheckSquare, Square } from 'lucide-react';
import type { Chapter } from '@/types';
import { deriveChapterLifecycle, hasChangedAudio } from '@/pages/Book/lib/chapterLifecycle';
import { formatLength } from '@/utils/format';
import { AcxStatusCapsule } from '@/pages/Book/components/AcxStatusCapsule';

interface AssemblyChapterPickerProps {
  chapters: Chapter[];
  selectedChapterIds: Set<string>;
  submitting?: boolean;
  onToggleChapter: (chapterId: string) => void;
  onSelectAllRendered: () => void;
  onCancel: () => void;
  onConfirm: () => void;
  /** Output options, shown between the chapter list and the buttons. */
  children?: ReactNode;
}

export function AssemblyChapterPicker({
  chapters,
  selectedChapterIds,
  submitting = false,
  onToggleChapter,
  onSelectAllRendered,
  onCancel,
  onConfirm,
  children,
}: AssemblyChapterPickerProps) {
  const renderedChapters = chapters.filter((chapter) => deriveChapterLifecycle(chapter) === 'Rendered');
  const allRenderedSelected = renderedChapters.length > 0
    && renderedChapters.every((chapter) => selectedChapterIds.has(chapter.id));

  // The picker replaces the Assemble Project button in place, so focus moves
  // to its first control instead of falling to <body> (#610).
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    sectionRef.current?.querySelector<HTMLElement>('button:not([disabled]), input:not([disabled])')?.focus();
  }, []);

  return (
    <section ref={sectionRef} className="assembly-picker" aria-label="Assembly chapter selection">
      <div className="assembly-picker__header">
        <div>
          <h2>Select chapters for assembly</h2>
          <p>Choose from the chapters that have audio.</p>
        </div>
        <button type="button" className="btn-ghost" onClick={onSelectAllRendered} disabled={renderedChapters.length === 0}>
          {allRenderedSelected ? <CheckSquare size={16} aria-hidden="true" /> : <Square size={16} aria-hidden="true" />}
          Select all rendered
        </button>
      </div>

      <div className="assembly-picker__list">
        {chapters.map((chapter, index) => {
          const lifecycle = deriveChapterLifecycle(chapter);
          const isRendered = lifecycle === 'Rendered';
          const isChanged = hasChangedAudio(chapter);
          const selected = selectedChapterIds.has(chapter.id);
          const checkboxId = `assembly-chapter-${chapter.id}`;

          return (
            <div key={chapter.id} className="assembly-picker__item">
              <label htmlFor={checkboxId} className="assembly-picker__row">
                <input
                  id={checkboxId}
                  type="checkbox"
                  checked={selected}
                  // A ticked chapter that lost its audio can still be unticked.
                  disabled={!isRendered && !isChanged && !selected}
                  onChange={() => onToggleChapter(chapter.id)}
                />
                <span className="assembly-picker__number">{index + 1}</span>
                <span className="assembly-picker__text">
                  <span className="assembly-picker__title">{chapter.title}</span>
                  {isChanged && (
                    <span className="assembly-picker__note assembly-picker__note--changed">
                      {selected ? 'Changed since it was rendered. Uses the old audio.' : 'Changed since it was rendered'}
                    </span>
                  )}
                  {!isRendered && !isChanged && (
                    <span className="assembly-picker__note">
                      {lifecycle === 'Error' ? 'The last render failed' : 'Not rendered yet'}
                    </span>
                  )}
                </span>
                <span className="assembly-picker__duration">
                  {chapter.audio_length_seconds ? formatLength(chapter.audio_length_seconds) : ''}
                </span>
              </label>
              {/* Outside the label, so it is not read as part of the checkbox's name. */}
              {(isRendered || isChanged) && <AcxStatusCapsule chapter={chapter} />}
            </div>
          );
        })}
      </div>

      {children}

      <div className="assembly-picker__footer">
        <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>
        <button
          type="button"
          className="btn-primary"
          // Not `disabled` while sending: that drops focus, and a refusal's dialog
          // could not return to this button.
          onClick={() => { if (!submitting) onConfirm(); }}
          aria-disabled={submitting || undefined}
          disabled={!chapters.some((chapter) => selectedChapterIds.has(chapter.id))}
        >
          Confirm Assembly
        </button>
      </div>
    </section>
  );
}
