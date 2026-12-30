import { useEffect, useLayoutEffect, useRef } from 'react';
import type React from 'react';

/** A release this far from the press was aimed somewhere else. */
const SLOP_PX = 6;

/**
 * A save can redraw the lines while a press is held. The word moves to another
 * element, and the browser sends the click to whatever holds both, which does
 * nothing with it. So what a press means is worked out when it starts, and done
 * on release if `data` changed or the element went away. Otherwise the
 * browser's own click is left to do it.
 */
export function useKeptPress(data: unknown, actionFor: (event: React.PointerEvent) => (() => void) | null) {
  const latest = useRef(data);
  useLayoutEffect(() => {
    latest.current = data;
  });
  const press = useRef<{ act: () => void; data: unknown; element: Element; x: number; y: number; id: number } | null>(null);
  /** The press has been acted on, so its click must not do it again. */
  const done = useRef(false);

  useEffect(() => {
    const release = (event: PointerEvent) => {
      const held = press.current;
      if (!held || event.pointerId !== held.id) return;
      press.current = null;
      if (latest.current === held.data && held.element.isConnected) return;
      if (Math.hypot(event.clientX - held.x, event.clientY - held.y) > SLOP_PX) return;
      // A selection has its own button.
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) return;
      done.current = true;
      held.act();
    };
    const cancel = () => { press.current = null; };
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', cancel, true);
    return () => {
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', cancel, true);
    };
  }, []);

  return {
    onPointerDownCapture: (event: React.PointerEvent) => {
      done.current = false;
      press.current = null;
      if (event.button !== 0 || event.ctrlKey) return;
      const act = actionFor(event);
      if (act) press.current = { act, data, element: event.target as Element, x: event.clientX, y: event.clientY, id: event.pointerId };
    },
    onClickCapture: (event: React.MouseEvent) => {
      // A click from the keyboard has no detail and is always its own.
      if (!done.current || event.detail === 0) return;
      done.current = false;
      event.stopPropagation();
      event.preventDefault();
    },
  };
}
