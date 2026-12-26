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
 * A page's toolbar controls. On a wide window they sit in the window
 * toolbar beside the page title, as in a macOS window. At 1024 px and below
 * (the sidebar leaves too little room, and at phone width the toolbar holds
 * the navigation button and the brand) they render in place as the page's
 * own toolbar row.
 */
export const TOOLBAR_INLINE_QUERY = '(max-width: 1024px)';

export function ToolbarActions({ label, children }: { label: string; children: ReactNode }) {
  const slot = useContext(ToolbarSlotContext);
  const isNarrow = useMediaQuery(TOOLBAR_INLINE_QUERY);

  const row = (
    <div className="page-toolbar" role="group" aria-label={label}>
      {children}
    </div>
  );

  if (slot === undefined || isNarrow) return row;
  if (slot === null) return null;
  return createPortal(row, slot);
}

/**
 * Puts a page's whole toolbar into the window toolbar at every width. The
 * chapter editor uses it so its toolbar is the window toolbar (M3): one row,
 * not the book toolbar with the editor's own toolbar under it. With no shell
 * (a unit test) it renders in place.
 */
export function ToolbarPortal({ children }: { children: ReactNode }) {
  const slot = useContext(ToolbarSlotContext);
  if (slot === undefined) return <>{children}</>;
  if (slot === null) return null;
  return createPortal(children, slot);
}
