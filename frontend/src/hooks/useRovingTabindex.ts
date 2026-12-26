import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

/**
 * Roving tabindex for a composite widget (WAI-ARIA APG): the whole set is one
 * tab stop, arrow keys move focus inside it, Home/End jump to the ends and
 * Enter/Space activate the focused item.
 *
 * The hook never assigns an ARIA role. Plain lists (Listen, Revise) can use
 * listbox/option; a surface whose items hold their own buttons or selects
 * (the Cast script view) needs the APG grid pattern instead, and the caller
 * picks that role. Items may mount and unmount between renders: refs that are
 * missing are skipped, never dereferenced.
 *
 * Boundary choice: with `loop` false (the default) the ends clamp, so Down on
 * the last item stays there. Set `loop` to wrap.
 */
export type RovingOrientation = 'vertical' | 'horizontal' | 'both';

export interface UseRovingTabindexOptions {
  itemCount: number;
  orientation?: RovingOrientation;
  onActivate?: (index: number) => void;
  initialIndex?: number;
  loop?: boolean;
  /**
   * Arrow keys, Home and End also activate the item they move to, as the APG
   * radio group pattern does (#610). Enter and Space still activate.
   */
  selectionFollowsFocus?: boolean;
  /** Items the arrow keys, Home and End step over (a disabled button cannot take focus). */
  isItemDisabled?: (index: number) => boolean;
}

export interface RovingItemProps {
  tabIndex: 0 | -1;
  onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
  onFocus: () => void;
  ref: (el: HTMLElement | null) => void;
}

export interface UseRovingTabindexResult {
  activeIndex: number;
  setActiveIndex: (index: number, options?: { focus?: boolean }) => void;
  getItemProps: (index: number) => RovingItemProps;
}

function clampIndex(index: number, count: number): number {
  if (count <= 0) return 0;
  return Math.min(Math.max(index, 0), count - 1);
}

export function useRovingTabindex({
  itemCount,
  orientation = 'vertical',
  onActivate,
  initialIndex = 0,
  loop = false,
  selectionFollowsFocus = false,
  isItemDisabled,
}: UseRovingTabindexOptions): UseRovingTabindexResult {
  const [activeIndex, setActiveIndexState] = useState(() => clampIndex(initialIndex, itemCount));
  const itemRefs = useRef<Array<HTMLElement | null>>([]);
  const refCallbacks = useRef<Array<(el: HTMLElement | null) => void>>([]);
  const pendingFocus = useRef<number | null>(null);

  // A shrinking list must never leave the only tab stop pointing past the end.
  useEffect(() => {
    setActiveIndexState((current) => clampIndex(current, itemCount));
  }, [itemCount]);

  useEffect(() => {
    if (pendingFocus.current === null) return;
    const target = itemRefs.current[pendingFocus.current];
    pendingFocus.current = null;
    target?.focus();
  }, [activeIndex]);

  const setActiveIndex = useCallback(
    (index: number, options?: { focus?: boolean }) => {
      const next = clampIndex(index, itemCount);
      if (options?.focus !== false) {
        pendingFocus.current = next;
        // Focus synchronously when the index is unchanged, since no effect runs.
        itemRefs.current[next]?.focus();
      }
      setActiveIndexState(next);
    },
    [itemCount],
  );

  const move = useCallback(
    (from: number, delta: number) => {
      if (itemCount <= 0) return from;
      const raw = from + delta;
      if (loop) return (raw + itemCount) % itemCount;
      return clampIndex(raw, itemCount);
    },
    [itemCount, loop],
  );

  const handleKeyDown = useCallback(
    (index: number, event: ReactKeyboardEvent<HTMLElement>) => {
      const vertical = orientation === 'vertical' || orientation === 'both';
      const horizontal = orientation === 'horizontal' || orientation === 'both';
      let next: number | null = null;
      // Direction to keep stepping when the target item is disabled.
      let step = 1;
      switch (event.key) {
        case 'ArrowDown':
          if (vertical) next = move(index, 1);
          break;
        case 'ArrowUp':
          step = -1;
          if (vertical) next = move(index, -1);
          break;
        case 'ArrowRight':
          if (horizontal) next = move(index, 1);
          break;
        case 'ArrowLeft':
          step = -1;
          if (horizontal) next = move(index, -1);
          break;
        case 'Home':
          next = 0;
          break;
        case 'End':
          step = -1;
          next = Math.max(itemCount - 1, 0);
          break;
        case 'Enter':
        case ' ':
          event.preventDefault();
          onActivate?.(index);
          return;
        default:
          return;
      }
      if (next === null) return;
      event.preventDefault();
      if (isItemDisabled) {
        // Step over disabled items; with none enabled that way, stay put.
        let tries = 0;
        while (next !== null && isItemDisabled(next) && tries < itemCount) {
          const after: number = move(next, step);
          next = after === next ? null : after;
          tries += 1;
        }
        if (next === null || isItemDisabled(next)) return;
      }
      setActiveIndex(next);
      if (selectionFollowsFocus) onActivate?.(next);
    },
    [isItemDisabled, itemCount, move, onActivate, orientation, selectionFollowsFocus, setActiveIndex],
  );

  const getItemProps = useCallback(
    (index: number): RovingItemProps => {
      if (!refCallbacks.current[index]) {
        refCallbacks.current[index] = (el: HTMLElement | null) => {
          itemRefs.current[index] = el;
        };
      }
      return {
        tabIndex: index === activeIndex ? 0 : -1,
        onKeyDown: (event) => handleKeyDown(index, event),
        onFocus: () => {
          if (index !== activeIndex) setActiveIndexState(index);
        },
        ref: refCallbacks.current[index],
      };
    },
    [activeIndex, handleKeyDown],
  );

  return { activeIndex, setActiveIndex, getItemProps };
}
