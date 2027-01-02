import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ChapterNote } from '@/api';
import { StatusCapsule } from '@/components/ui/StatusCapsule';
import { clockTime } from './AnnotationsPanel';

const CARD_GAP = 10;
/** How far below a card's top edge the line from its sentence arrives. */
const TIE_DROP = 22;

export interface NotesMarginProps {
  notes: ChapterNote[];
  /** Line number (1-based) by line id; a note whose line is not in it was removed. */
  lineNumberById: Map<string, number>;
  /** Beside the text, each card level with its line; otherwise a list under it. */
  beside: boolean;
  /** The element holding both the text and these cards, which the red line is drawn in. */
  container: HTMLElement | null;
  /** A noted line's words, to hang a card and the red line from. */
  anchorFor: (segmentId: string) => Element | null;
  selectedId: string | null;
  /** Why the last change made from a card failed. */
  error: { noteId: string; message: string } | null;
  onSelect: (note: ChapterNote) => void;
  onRerender: (noteId: string) => Promise<unknown>;
  /** Removes the note; the toast it raises offers Undo. */
  onDone: (noteId: string) => void;
}

/**
 * Listen's notes as margin comments. Choosing one marks its sentence and, when
 * there is a margin, joins the two with a red curve. The cards and the text
 * scroll together, so only a change of size moves anything.
 */
export function NotesMargin({
  notes, lineNumberById, beside, container, anchorFor, selectedId, error, onSelect, onRerender, onDone,
}: NotesMarginProps) {
  const cards = useRef(new Map<string, HTMLElement>());
  const [busy, setBusy] = useState(false);
  const [tie, setTie] = useState<{ path: string; x: number; y: number } | null>(null);

  const place = () => {
    if (!container) return;
    if (!beside) {
      cards.current.forEach((card) => { card.style.top = ''; });
      container.style.minHeight = '';
      setTie(null);
      return;
    }
    const base = container.getBoundingClientRect();
    let bottom = 0;
    let next: typeof tie = null;
    notes.forEach((note) => {
      const card = cards.current.get(note.id);
      if (!card) return;
      const rects = note.segment_id && lineNumberById.has(note.segment_id)
        ? anchorFor(note.segment_id)?.getClientRects() : undefined;
      const level = rects?.length ? rects[0].top - base.top : 0;
      const top = Math.max(level, bottom ? bottom + CARD_GAP : 0);
      card.style.top = `${top}px`;
      bottom = top + card.offsetHeight;
      if (note.id !== selectedId || !rects?.length) return;
      const end = rects[rects.length - 1];
      const x = end.right - base.left;
      const y = end.bottom - base.top + 1;
      const box = card.getBoundingClientRect();
      const toX = box.left - base.left;
      const toY = box.top - base.top + TIE_DROP;
      const bend = (toX - x) / 2;
      next = { path: `M ${x} ${y} C ${x + bend} ${y}, ${toX - bend} ${toY}, ${toX} ${toY}`, x, y };
    });
    container.style.minHeight = bottom ? `${bottom}px` : '';
    const drawn: typeof tie = next;
    setTie((current) => (current?.path === (drawn as typeof tie)?.path ? current : drawn));
  };

  // After every render, and whenever the text or a card changes size (window,
  // text width, fonts, a card opening its actions).
  const placeRef = useRef(place);
  useLayoutEffect(() => {
    placeRef.current = place;
    place();
  });
  useEffect(() => {
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => placeRef.current());
    observer.observe(container);
    Array.from(container.children).forEach((child) => observer.observe(child));
    cards.current.forEach((card) => observer.observe(card));
    return () => {
      observer.disconnect();
      container.style.minHeight = '';
    };
  }, [container, notes, beside]);

  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    await action();
    setBusy(false);
  };

  if (notes.length === 0) return null;

  return (
    <>
      <aside className={beside ? 'listen-margin listen-margin--beside' : 'listen-margin'} aria-label="Notes">
        <ul className="listen-margin__list">
          {notes.map((note) => {
            const number = note.segment_id ? lineNumberById.get(note.segment_id) ?? null : null;
            const selected = note.id === selectedId;
            const where = number ? `line ${number}` : 'a line no longer in the chapter';
            return (
              <li
                key={note.id}
                className={selected ? 'margin-note margin-note--selected' : 'margin-note'}
                data-testid={`note-${note.id}`}
                ref={(element) => {
                  if (element) cards.current.set(note.id, element);
                  else cards.current.delete(note.id);
                }}
              >
                <button type="button" className="margin-note__body" aria-pressed={selected} onClick={() => onSelect(note)}>
                  <span className="margin-note__where">
                    {number ? `Line ${number}` : 'Line removed'}
                    {note.position_seconds !== null ? ` · ${clockTime(note.position_seconds)}` : ''}
                  </span>
                  <span className="margin-note__text">{note.text}</span>
                </button>
                {note.rerender_job_id ? <StatusCapsule tone="neutral">Sent to render</StatusCapsule> : null}
                {selected ? (
                  <div className="margin-note__actions">
                    {!note.rerender_job_id && number ? (
                      <button
                        type="button"
                        className="inspector-btn inspector-btn--filled"
                        disabled={busy}
                        onClick={() => void act(() => onRerender(note.id))}
                        aria-label={`Render line ${number} again`}
                      >
                        Render again
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="inspector-btn inspector-btn--accent"
                      disabled={busy}
                      onClick={() => onDone(note.id)}
                      aria-label={`Done, remove the note on ${where}`}
                    >
                      Done
                    </button>
                  </div>
                ) : null}
                {error?.noteId === note.id ? <p className="listen-inspector__error" role="status">{error.message}</p> : null}
              </li>
            );
          })}
        </ul>
      </aside>
      {beside && tie ? (
        <svg className="listen-tie" aria-hidden="true" data-testid="note-tie">
          <path d={tie.path} />
          <circle cx={tie.x} cy={tie.y} r={4} />
        </svg>
      ) : null}
    </>
  );
}
