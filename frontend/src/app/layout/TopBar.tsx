import { useLocation, useMatch, useNavigate } from 'react-router-dom';
import { getActiveNavId } from '@/app/layout/navData';
import type { ReactNode } from 'react';
import { BrandLogo } from '@/components/layout/BrandLogo';
import { BookToolbar } from '@/app/layout/BookToolbar';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import type { StudioShellState } from '@/app/navigation/model';

type TopBarShellState = Pick<StudioShellState, 'navigation' | 'hydration'>;

interface TopBarProps {
  /** Overrides the page title shown for non-book routes. */
  title?: ReactNode;
  mobileNavButton?: ReactNode;
  shellState?: TopBarShellState;
  /** Receives the trailing slot a page fills with its own controls (ToolbarActions). */
  actionsRef?: (node: HTMLDivElement | null) => void;
}

type ConnectionTone = 'success' | 'warning' | 'muted';

const PAGE_TITLES: Record<string, string> = {
  library: 'Library',
  voices: 'Voices',
  queue: 'Queue',
  // Settings panes (M5): the toolbar names the pane, as System Settings does.
  general: 'General',
  engines: 'Engines',
  integrations: 'Outside apps',
  insights: 'Insights',
  about: 'About',
  'developer-settings': 'Developer',
  help: 'Help',
};

// Undefined (rather than a guessed fallback) when the route has no known
// title, such as the Welcome splash: no title is better than a wrong one.
function getDefaultTitle(pathname: string): string | undefined {
  return PAGE_TITLES[getActiveNavId(pathname)];
}

function getConnectionState(status?: TopBarShellState['hydration']['status']): {
  tone: ConnectionTone;
  label: string;
} {
  switch (status) {
    case 'ready':
      return { tone: 'success', label: 'Connected' };
    case 'bootstrap':
      return { tone: 'warning', label: 'Connecting' };
    case 'reconnecting':
      return { tone: 'warning', label: 'Reconnecting' };
    case 'recovering':
      return { tone: 'warning', label: 'Recovering' };
    case 'refreshing':
      return { tone: 'warning', label: 'Refreshing' };
    case 'error':
      return { tone: 'muted', label: 'Not connected' };
    default:
      return { tone: 'muted', label: 'Not connected' };
  }
}

/**
 * The window toolbar at the top of the content column. Inside a book it is
 * the book toolbar (title and stages), in the chapter editor it holds the
 * editor's own toolbar, and elsewhere it carries the page title.
 * The connection state shows only when something is wrong, with a word, not
 * a bare dot. At phone width it also carries the navigation button and the
 * brand, which the hidden sidebar holds on desktop.
 */
export function TopBar({ title, mobileNavButton, shellState, actionsRef }: TopBarProps) {
  const navigate = useNavigate();
  // The sidebar holds the brand on desktop; render this one only when the
  // sidebar is hidden so assistive tech never meets two home links.
  const isPhone = useMediaQuery('(max-width: 768px)');
  const { pathname } = useLocation();
  const inBook = Boolean(useMatch('/book/:bookId/*'));
  const inChapterEditor = Boolean(useMatch('/book/:bookId/chapter/:chapterId'));
  const defaultTitle = getDefaultTitle(pathname);
  const connection = getConnectionState(shellState?.hydration.status);

  const connectionStatus = (
    <span className="top-bar__connection" role="status" data-state={connection.tone}>
      {connection.tone === 'success' ? (
        <span className="sr-only">{connection.label}</span>
      ) : (
        <>
          <span className="top-bar__connection-dot" aria-hidden="true" />
          <span className="top-bar__connection-label">{connection.label}</span>
        </>
      )}
    </span>
  );

  // The chapter editor's toolbar is the window toolbar (M3): it portals into
  // this slot (ToolbarPortal), so there is one row, not two.
  if (inChapterEditor) {
    return (
      <header className="top-bar top-bar--chapter">
        {mobileNavButton}
        <div ref={actionsRef} className="top-bar__chapter" data-testid="chapter-toolbar-slot" />
        {connectionStatus}
      </header>
    );
  }

  if (inBook) {
    return (
      <header className="top-bar top-bar--book">
        <BookToolbar leading={mobileNavButton} />
        {connectionStatus}
      </header>
    );
  }

  const pageTitle = title ?? defaultTitle;

  return (
    <header className="top-bar">
      {mobileNavButton}

      {isPhone ? (
        <button
          type="button"
          className="top-bar__brand-btn"
          aria-label="Audiobook Studio home"
          onClick={() => navigate('/')}
        >
          <BrandLogo scale={0.7} showIcon />
        </button>
      ) : null}

      {pageTitle ? <div className="top-bar__title">{pageTitle}</div> : null}

      <div className="top-bar__spacer" />

      {actionsRef ? <div ref={actionsRef} className="top-bar__actions" /> : null}

      {connectionStatus}
    </header>
  );
}
