import type { LucideIcon } from 'lucide-react';
import {
  FlaskConical,
  Layers,
  Library,
  Mic,
  Plug,
  Puzzle,
  Radio,
  Settings,
} from 'lucide-react';

export interface NavItem {
  id: string;
  label: string;
  path: string;
  icon: LucideIcon;
  /** Shows the live queue count as a badge. */
  badge?: 'queue';
  /**
   * In the desktop sidebar this item opens the Queue popover instead of
   * navigating; `path` is where "Show all" (and the phone drawer) goes.
   */
  opensQueuePopover?: boolean;
}

export interface NavGroup {
  /** Stable key. */
  id: string;
  /** Visible heading, or null for an unlabelled group. */
  label: string | null;
  items: NavItem[];
}

/** The sidebar's two places: destinations at the top, setup pinned at the bottom. */
export interface NavModel {
  top: NavGroup[];
  bottom: NavGroup[];
}

const STUDIO_GROUP: NavGroup = {
  id: 'studio',
  label: 'Studio',
  items: [
    { id: 'library', label: 'Library', path: '/library', icon: Library },
    { id: 'voices', label: 'Voices', path: '/voices', icon: Mic },
    { id: 'queue', label: 'Queue', path: '/queue', icon: Layers, badge: 'queue', opensQueuePopover: true },
  ],
};

const SETUP_GROUP: NavGroup = {
  id: 'setup',
  label: null,
  items: [
    { id: 'engines', label: 'Engines', path: '/engines', icon: Puzzle },
    { id: 'integrations', label: 'Integrations', path: '/integrations', icon: Plug },
    { id: 'settings', label: 'Settings', path: '/settings', icon: Settings },
  ],
};

const DEVELOPER_GROUP: NavGroup = {
  id: 'developer',
  label: 'Developer',
  items: [
    { id: 'progress-test', label: 'Progress test', path: '/progress-test', icon: FlaskConical },
    { id: 'event-stream', label: 'Event stream', path: '/event-stream', icon: Radio },
  ],
};

export function buildNavModel(devMode: boolean): NavModel {
  return {
    top: [STUDIO_GROUP],
    bottom: devMode ? [DEVELOPER_GROUP, SETUP_GROUP] : [SETUP_GROUP],
  };
}

export function getActiveNavId(pathname: string): string {
  const path = pathname || '/';

  // The splash (index route) highlights nothing in the sidebar.
  if (path === '/') {
    return '';
  }

  // Inside a book the book's own row under "Recent books" is the selection.
  if (path.startsWith('/book/')) {
    return '';
  }

  if (path === '/library' || path.startsWith('/library') || path.startsWith('/project/') || path.startsWith('/chapter/')) {
    return 'library';
  }

  if (path.startsWith('/voices')) {
    return 'voices';
  }

  if (path.startsWith('/queue') || path.startsWith('/activity')) {
    return 'queue';
  }

  if (path.startsWith('/engines')) {
    return 'engines';
  }

  if (path.startsWith('/integrations')) {
    return 'integrations';
  }

  if (path.startsWith('/settings')) {
    return 'settings';
  }

  if (path === '/progress-test') {
    return 'progress-test';
  }

  if (path === '/event-stream') {
    return 'event-stream';
  }

  return 'library';
}

/** The book id when the route is inside a book (`/book/:bookId/...`), else null. */
export function getActiveBookId(pathname: string): string | null {
  const match = /^\/book\/([^/]+)/.exec(pathname || '');
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    // A malformed escape typed into the address bar (`/book/%zz`) must not
    // crash the sidebar; it simply matches no recent book.
    return match[1];
  }
}
