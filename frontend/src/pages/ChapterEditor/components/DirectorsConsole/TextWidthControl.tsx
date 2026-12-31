import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createLucideIcon, TextAlignJustify } from 'lucide-react';
import { clampTextWidth, getTextWidthPreference, setTextWidthPreference } from '@/utils/textWidthPreference';

const TextWidthIcon = createLucideIcon('text-width', [
  ['path', { d: 'M3 4v16', key: 'left' }],
  ['path', { d: 'M21 4v16', key: 'right' }],
  ['path', { d: 'M7 12h10', key: 'line' }],
  ['path', { d: 'm10 9-3 3 3 3', key: 'arrow-left' }],
  ['path', { d: 'm14 9 3 3-3 3', key: 'arrow-right' }],
]);
const NarrowTextIcon = createLucideIcon('text-narrow', [
  ['path', { d: 'M8 6h8', key: 'top' }],
  ['path', { d: 'M8 12h8', key: 'middle' }],
  ['path', { d: 'M8 18h8', key: 'bottom' }],
]);

// Room inside the canvas's padding. Below the first, the narrow column already
// fills it; from the second, Play fits in the margin (workspace.css).
const MIN_ROOM = 576;
const PLAY_IN_MARGIN_ROOM = 700;
const NO_ROOM = 'No room for wider text. Close the inspector or widen the window.';

/**
 * Toolbar button with a slider for the width of the chapter text. It writes the
 * chosen width and the room straight onto the canvas, so neither a drag nor a
 * window resize re-renders the text.
 */
export const TextWidthControl: React.FC<{ canvas: HTMLElement | null }> = ({ canvas }) => {
  const [width, setWidth] = useState(getTextWidthPreference);
  const [open, setOpen] = useState(false);
  const [hasRoom, setHasRoom] = useState(true);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const panelId = useId();
  const sliderId = useId();

  useLayoutEffect(() => {
    canvas?.style.setProperty('--text-width', String(width / 100));
  }, [canvas, width]);

  useEffect(() => {
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const room = entry.contentRect.width;
      canvas.style.setProperty('--canvas-room', `${room}px`);
      canvas.toggleAttribute('data-play-in-margin', room >= PLAY_IN_MARGIN_ROOM);
      setHasRoom(room >= MIN_ROOM);
    });
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      canvas.style.removeProperty('--canvas-room');
      canvas.removeAttribute('data-play-in-margin');
    };
  }, [canvas]);

  useEffect(() => {
    if (hasRoom) return;
    if (wrapperRef.current?.contains(document.activeElement)) triggerRef.current?.focus();
    setOpen(false);
  }, [hasRoom]);

  useEffect(() => {
    if (!open) return;
    sliderRef.current?.focus();
    const handlePointer = (event: MouseEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handlePointer);
    return () => document.removeEventListener('mousedown', handlePointer);
  }, [open]);

  const change = (value: number) => {
    const next = clampTextWidth(value);
    setWidth(next);
    setTextWidthPreference(next);
  };

  return (
    <div
      className="workspace-menu"
      ref={wrapperRef}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="workspace-toolbar__icon-btn"
        aria-label="Text width"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-disabled={!hasRoom}
        title={hasRoom ? 'Text width' : NO_ROOM}
        onClick={() => { if (hasRoom) setOpen((value) => !value); }}
      >
        <TextWidthIcon size={16} aria-hidden="true" />
      </button>
      {open && (
        <div id={panelId} role="dialog" aria-label="Text width" tabIndex={-1} className="workspace-menu__list workspace-menu__list--end text-width">
          <div className="text-width__top">
            <label htmlFor={sliderId}>Text width</label>
            <output htmlFor={sliderId}>{width}%</output>
          </div>
          <div className="text-width__row">
            <NarrowTextIcon size={16} aria-hidden="true" />
            <input
              ref={sliderRef}
              id={sliderId}
              type="range"
              min={0}
              max={100}
              value={width}
              aria-valuetext={`${width}%`}
              onChange={(event) => change(Number(event.target.value))}
            />
            <TextAlignJustify size={16} aria-hidden="true" />
          </div>
        </div>
      )}
    </div>
  );
};
