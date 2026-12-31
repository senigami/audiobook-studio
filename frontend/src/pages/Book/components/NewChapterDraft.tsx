import { useEffect, type RefObject } from 'react';

interface NewChapterDraftProps {
  title: string;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  failed: boolean;
  onType: (text: string) => void;
  onRetry: () => void;
  onDiscard: () => void;
}

/** The new chapter's text box, shown at once so typing never waits for the server. */
export function NewChapterDraft({ title, textareaRef, failed, onType, onRetry, onDiscard }: NewChapterDraftProps) {
  useEffect(() => {
    textareaRef.current?.focus();
  }, [textareaRef]);

  return (
    <section className="chapter-text-panel" aria-label="New chapter">
      <div className="chapter-text-panel__header">
        <div>
          <span className="chapter-text-panel__eyebrow">{failed ? 'Not added' : 'Adding chapter'}</span>
          <h2>{title}</h2>
        </div>
      </div>
      {failed && (
        <div className="chapter-text-panel__warning" role="alert">
          <p>Couldn't add the chapter. Your text is still here.</p>
          <button type="button" className="btn-primary" onClick={onRetry}>Try again</button>
          <button type="button" className="btn-ghost" onClick={onDiscard}>Discard</button>
        </div>
      )}
      <div className="chapter-text-panel__editor">
        <textarea
          ref={textareaRef}
          aria-label="Chapter manuscript text"
          onChange={(event) => onType(event.target.value)}
          className="chapter-text-panel__textarea"
          placeholder="Start typing your chapter text here…"
        />
      </div>
    </section>
  );
}
