import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useMediaQuery } from '@/hooks/useMediaQuery';

/**
 * The window toolbar's trailing slot. `undefined` means there is no shell
 * (a page rendered on its own, as in unit tests); `null` means the shell is
 * there but the slot has not mounted yet (or the toolbar is the book
 * toolbar, which has no slot).
 */
const ToolbarSlotContext = createContext<HTMLElement | null | undefined>(undefined);

export const ToolbarSlotProvider = ToolbarSlotContext.Provider;

/**
 * A page's toolbar controls. On desktop they sit in the window toolbar
 * beside the page title, as in a macOS window; at phone width, where the
 * toolbar holds the navigation button and the brand, they render in place
 * as the page's own toolbar row.
 */
export function ToolbarActions({ label, children }: { label: string; children: ReactNode }) {
  const slot = useContext(ToolbarSlotContext);
  const isPhone = useMediaQuery('(max-width: 768px)');

  const row = (
    <div className="page-toolbar" role="group" aria-label={label}>
      {children}
    </div>
  );

  if (slot === undefined || isPhone) return row;
  if (slot === null) return null;
  return createPortal(row, slot);
}
