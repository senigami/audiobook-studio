import { useEffect, useRef } from 'react';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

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
  const previousFocusRef = useRef<Element | null>(null);
  const wasOpenRef = useRef(false);
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  // Capture the opener during render: an autoFocus child steals focus at commit,
  // before any effect could read document.activeElement.
  if (isOpen && !wasOpenRef.current) {
    previousFocusRef.current = document.activeElement;
  }
  wasOpenRef.current = isOpen;

  // Move focus in on open; return it to the opener on close or unmount.
  useEffect(() => {
    if (!isOpen) return;
    const container = ref.current;
    if (container && !container.contains(document.activeElement)) {
      const first = container.querySelectorAll<HTMLElement>(FOCUSABLE)[0];
      (first ?? container).focus();
    }
    return () => {
      const el = previousFocusRef.current;
      previousFocusRef.current = null;
      if (el && el instanceof HTMLElement && el.isConnected) el.focus();
    };
  }, [isOpen, ref]);

  // Trap Tab/Shift-Tab inside the container.
  useEffect(() => {
    if (!isOpen || !ref.current) return;

    const handleKeyDown = (e: KeyboardEvent) => {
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
        if (document.activeElement === first) {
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
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, ref]);
}
