import { useEffect, useRef, useState } from 'react';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

// Open traps, bottom to top. Every trap listens on document, so only the top one
// may act on a key, or one Escape would close a dialog and the one beneath it.
type TrapEntry = { ref: React.RefObject<HTMLElement | null> };
const openTraps: TrapEntry[] = [];

function pushTrap(entry: TrapEntry) {
  // A parent and child dialog opening in one commit run their effects child first;
  // a container that holds an already-open trap belongs beneath it.
  const mine = entry.ref.current;
  const below = mine ? openTraps.findIndex(t => t.ref.current && mine.contains(t.ref.current)) : -1;
  if (below === -1) openTraps.push(entry);
  else openTraps.splice(below, 0, entry);
}

function popTrap(entry: TrapEntry) {
  const i = openTraps.indexOf(entry);
  if (i !== -1) openTraps.splice(i, 1);
}

/**
 * useFocusTrap: the one shared focus behaviour for every modal, sheet and drawer.
 * While `isOpen` it traps Tab/Shift-Tab inside `ref`, moves focus in (unless an
 * element inside already has it, e.g. autoFocus), closes on Escape when `onEscape`
 * is given, and returns focus to the opener on close or unmount.
 *
 * @param ref      - RefObject pointing at the dialog/panel container element.
 * @param isOpen   - Whether the overlay is currently visible.
 * @param onEscape - Optional; called on Escape. Leave it off where the caller
 *                   already handles Escape itself.
 */
export function useFocusTrap(
  ref: React.RefObject<HTMLElement | null>,
  isOpen: boolean,
  onEscape?: () => void
): void {
  // The opener. An autoFocus child steals focus at commit, before any effect can
  // read document.activeElement, so it is taken two other ways: the element focused
  // when the hook first rendered (dialogs that mount open), and the last element
  // focused outside the container (dialogs that stay mounted and toggle).
  const [mountFocus] = useState<Element | null>(() =>
    typeof document === 'undefined' ? null : document.activeElement
  );
  // Two deep: an autoFocus child can be recorded as "outside" before the container's
  // ref attaches, which pushes the real opener back one place.
  const lastOutsideRef = useRef<Element | null>(null);
  const beforeLastRef = useRef<Element | null>(null);
  const openerRef = useRef<Element | null>(null);
  const onEscapeRef = useRef(onEscape);

  useEffect(() => {
    onEscapeRef.current = onEscape;
  });

  useEffect(() => {
    const track = (e: FocusEvent) => {
      const target = e.target as Node | null;
      if (target && !ref.current?.contains(target) && target !== lastOutsideRef.current) {
        beforeLastRef.current = lastOutsideRef.current;
        lastOutsideRef.current = target as Element;
      }
    };
    document.addEventListener('focusin', track);
    return () => document.removeEventListener('focusin', track);
  }, [ref]);

  // Move focus in on open; return it to the opener on close or unmount.
  useEffect(() => {
    if (!isOpen) return;
    const container = ref.current;
    const active = document.activeElement;
    if (active && container?.contains(active)) {
      // An autoFocus child already took focus, so fall back to the recorded opener.
      const last = lastOutsideRef.current;
      const recorded = last && container.contains(last) ? beforeLastRef.current : last;
      openerRef.current = recorded ?? mountFocus;
    } else {
      // <body> means the opener never took focus (Safari on click); returning to an
      // older recorded element would jump somewhere the user already left.
      openerRef.current = active === document.body ? null : active;
    }
    if (container && !container.contains(document.activeElement)) {
      const first = container.querySelectorAll<HTMLElement>(FOCUSABLE)[0];
      (first ?? container).focus();
    }
    return () => {
      const el = openerRef.current;
      openerRef.current = null;
      if (el && el instanceof HTMLElement && el.isConnected) el.focus();
    };
  }, [isOpen, ref, mountFocus]);

  // Trap Tab/Shift-Tab inside the container.
  useEffect(() => {
    if (!isOpen || !ref.current) return;
    const entry: TrapEntry = { ref };
    pushTrap(entry);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (openTraps[openTraps.length - 1] !== entry) return;
      // Escape during IME composition cancels the composition, not the dialog.
      if (e.isComposing) return;
      if (e.key === 'Escape' && onEscapeRef.current) {
        e.preventDefault();
        onEscapeRef.current();
        return;
      }
      if (e.key !== 'Tab' || !ref.current) return;

      const focusable = Array.from(
        ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)
      ).filter(el => !el.closest('[aria-hidden="true"]'));

      if (focusable.length === 0) {
        e.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (e.shiftKey) {
        if (document.activeElement === first || document.activeElement === ref.current) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      popTrap(entry);
    };
  }, [isOpen, ref]);
}
