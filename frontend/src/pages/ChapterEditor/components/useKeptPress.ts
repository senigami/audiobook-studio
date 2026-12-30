import { useEffect, useLayoutEffect, useRef } from 'react';
import type React from 'react';

/** A release this far from the press was aimed somewhere else. */
const SLOP_PX = 6;

interface Press {
  act: () => void;
  data: unknown;
  element: Element;
  marker?: string;
  x: number;
  y: number;
  /** Where the button was let go, once it has been. */
  up?: { x: number; y: number; target: Element };
}

/** True when the pointer was let go over the script, or over the cue marker it was pressed on. */
function releasedOnScript({ up, marker }: Press): boolean {
  const under = document.elementFromPoint?.(up!.x, up!.y) ?? up!.target;
  const button = under.closest?.<HTMLElement>('button');
  if (button) return Boolean(marker) && button.dataset.pressSpan === marker;
  return Boolean(under.closest?.('.book-paragraph, .script-line-content'));
}

/**
 * A save can redraw the lines at any point between a press and its click. The
 * word then moves to another element, and the browser's click lands on whatever
 * holds both, or never comes. So what a press means is worked out when it
 * starts, and the press is kept until its click: if `data` has changed by then,
 * or the element has gone, it is done from what was seen. With no click, that
 * happens right after the release. Otherwise the click is left to act.
 */
export function useKeptPress(data: unknown, actionFor: (event: React.PointerEvent) => (() => void) | null) {
  const latest = useRef(data);
  useLayoutEffect(() => {
    latest.current = data;
  });
  const press = useRef<Press | null>(null);

  useEffect(() => {
    const forget = () => { press.current = null; };
    /** Ends a released press. True when it was done here, so the click must not be. */
    const finish = (): boolean => {
      const held = press.current;
      if (!held?.up) return false;
      forget();
      if (latest.current === held.data && held.element.isConnected) return false;
      if (Math.hypot(held.up.x - held.x, held.up.y - held.y) > SLOP_PX) return false;
      // A selection has its own button.
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) return false;
      if (!releasedOnScript(held)) return false;
      held.act();
      return true;
    };
    const release = (event: MouseEvent) => {
      const held = press.current;
      if (!held || event.button !== 0) return;
      held.up = { x: event.clientX, y: event.clientY, target: event.target as Element };
      // A click is dispatched with the mouseup, so it comes before this.
      setTimeout(() => { if (press.current === held) finish(); }, 0);
    };
    const click = (event: MouseEvent) => {
      // A click from the keyboard has no detail and is always its own.
      if (event.detail === 0 || !finish()) return;
      event.stopPropagation();
      event.preventDefault();
    };
    // Capture on window runs before the script's own handler records the new press.
    window.addEventListener('pointerdown', forget, true);
    window.addEventListener('mouseup', release, true);
    window.addEventListener('click', click, true);
    window.addEventListener('pointercancel', forget, true);
    window.addEventListener('blur', forget);
    document.addEventListener('visibilitychange', forget);
    return () => {
      window.removeEventListener('pointerdown', forget, true);
      window.removeEventListener('mouseup', release, true);
      window.removeEventListener('click', click, true);
      window.removeEventListener('pointercancel', forget, true);
      window.removeEventListener('blur', forget);
      document.removeEventListener('visibilitychange', forget);
    };
  }, []);

  return {
    onPointerDownCapture: (event: React.PointerEvent) => {
      if (event.button !== 0 || event.ctrlKey) return;
      const act = actionFor(event);
      if (!act) return;
      const element = event.target as Element;
      const marker = element.closest<HTMLElement>('button')?.dataset.pressSpan;
      press.current = { act, data, element, marker, x: event.clientX, y: event.clientY };
    },
  };
}
