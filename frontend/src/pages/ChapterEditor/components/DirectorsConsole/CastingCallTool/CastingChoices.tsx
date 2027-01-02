import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CastingSpeaker } from '@/api';
import { StatusCapsule } from '@/components/ui/StatusCapsule';
import type { CastingLine } from './speakers';

function hint(line: CastingLine): string {
  if (line.pronoun) {
    return line.name
      ? `The text only says “${line.pronoun}”. ${line.name} was named last.`
      : `The text only says “${line.pronoun}”.`;
  }
  if (!line.name) return 'This line came in without a settled speaker.';
  return line.needs_review
    ? `This line came in unsettled. The dialogue tag names ${line.name}.`
    : `The dialogue tag names ${line.name}.`;
}

interface CastingChoicesProps {
  line: CastingLine;
  /** The speaker the quotation shows now. */
  current: CastingSpeaker | null;
  unsure: boolean;
  /** Every cast member, for "Other…". */
  cast: CastingSpeaker[];
  /** The marked quotation the choices belong to, and the column they sit in. */
  anchor: HTMLElement | null;
  container: HTMLElement | null;
  onChoose: (speaker: CastingSpeaker | null) => void;
  onClose: (returnFocus: boolean) => void;
}

/**
 * The choices at a quotation: the likely speakers first, "No one", and "Other…"
 * for anyone in the cast or a name typed by hand.
 */
export const CastingChoices: React.FC<CastingChoicesProps> = ({
  line, current, unsure, cast, anchor, container, onChoose, onClose,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [other, setOther] = useState(false);
  const [name, setName] = useState('');

  // Under the quotation's last line, kept inside the text column.
  useLayoutEffect(() => {
    const place = () => {
      const popover = ref.current;
      if (!popover || !anchor || !container) return;
      const rects = anchor.getClientRects();
      if (rects.length === 0) return;
      const base = container.getBoundingClientRect();
      const left = rects[rects.length - 1].left - base.left;
      popover.style.top = `${rects[rects.length - 1].bottom - base.top + 8}px`;
      popover.style.left = `${Math.max(0, Math.min(left, base.width - popover.offsetWidth))}px`;
    };
    place();
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(place);
    observer.observe(container);
    return () => observer.disconnect();
  }, [anchor, container, other]);

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  useEffect(() => {
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (!ref.current?.contains(target) && !anchor?.contains(target)) onClose(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [anchor, onClose]);

  const offered = new Set(line.likely.map((speaker) => speaker.name.toLowerCase()));
  const rest = cast.filter((speaker) => !offered.has(speaker.name.toLowerCase()));

  return (
    <div
      ref={ref}
      className="casting-choices"
      role="dialog"
      aria-label={`Who says ${line.quote}`}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onClose(true);
      }}
    >
      <div className="casting-choices__title">
        <strong>{current ? current.name : unsure && line.name ? `${line.name}?` : 'No one'}</strong>
        {unsure ? <StatusCapsule tone="warning">Unsure</StatusCapsule> : null}
      </div>
      <p className="casting-choices__hint">{hint(line)}</p>
      <div className="casting-choices__row" role="group" aria-label="Likely speakers">
        {line.likely.map((speaker, index) => (
          <button
            key={speaker.name}
            type="button"
            className={index === 0 ? 'casting-choice casting-choice--first' : 'casting-choice'}
            aria-pressed={current?.name === speaker.name}
            onClick={() => onChoose(speaker)}
          >
            {speaker.name}
          </button>
        ))}
        <button type="button" className="casting-choice" onClick={() => onChoose(null)}>No one</button>
        <button type="button" className="casting-choice" aria-expanded={other} onClick={() => setOther((open) => !open)}>
          Other…
        </button>
      </div>
      {other ? (
        <div className="casting-choices__other">
          {rest.length > 0 ? (
            <div className="casting-choices__cast" role="group" aria-label="Rest of the cast">
              {rest.map((speaker) => (
                <button key={speaker.character_id} type="button" className="casting-choice" onClick={() => onChoose(speaker)}>
                  {speaker.name}
                </button>
              ))}
            </div>
          ) : null}
          <form
            className="casting-choices__new"
            onSubmit={(event) => {
              event.preventDefault();
              const typed = name.trim();
              if (!typed) return;
              const known = cast.find((speaker) => speaker.name.toLowerCase() === typed.toLowerCase());
              onChoose(known ?? { name: typed, character_id: null });
            }}
          >
            <input
              className="casting-choices__field"
              aria-label="New speaker name"
              placeholder="New name"
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <button type="submit" className="casting-choice" disabled={!name.trim()}>Use</button>
          </form>
        </div>
      ) : null}
    </div>
  );
};
