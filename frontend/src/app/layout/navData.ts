import type { LucideIcon } from 'lucide-react';
import { topicForScreen } from '@/help/topicForScreen';
import {
  ChartNoAxesColumn,
  CircleHelp,
  Code2,
  FlaskConical,
  Info,
  Layers,
  Library,
  Mic,
  Plug,
  Puzzle,
  Radio,
  SlidersHorizontal,
} from 'lucide-react';

export interface NavItem {
  id: string;
  label: string;
  path: string;
  icon: LucideIcon;
  /** Shows the live queue count as a badge. */
  badge?: 'queue';
  /**
   * This item opens the queue slide-out over the page instead of
   * navigating; `path` is the Queue page its "Show all" goes to.
   */
  opensQueueDrawer?: boolean;
}

export interface NavGroup {
  /** Stable key. */
  id: string;
  /** Visible heading, or null for an unlabelled group. */
  label: string | null;
  items: NavItem[];
}

/** The sidebar's two places: destinations at the top, the Settings panes pinned at the bottom. */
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
    { id: 'queue', label: 'Queue', path: '/queue', icon: Layers, badge: 'queue', opensQueueDrawer: true },
  ],
};

// Settings as System Settings panes (M5): each pane is a sidebar row. The
// Engines and Outside apps panes keep their own routes.
const SETTINGS_ITEMS: NavItem[] = [
  { id: 'general', label: 'General', path: '/settings', icon: SlidersHorizontal },
  { id: 'engines', label: 'Engines', path: '/engines', icon: Puzzle },
  { id: 'integrations', label: 'Outside apps', path: '/integrations', icon: Plug },
  { id: 'insights', label: 'Insights', path: '/settings/insights', icon: ChartNoAxesColumn },
  { id: 'about', label: 'About', path: '/settings/about', icon: Info },
];

const HELP_ITEM: NavItem = { id: 'help', label: 'Help', path: '/help', icon: CircleHelp };

const DEVELOPER_SETTINGS_ITEM: NavItem = {
  id: 'developer-settings',
  label: 'Developer',
  path: '/settings/developer',
  icon: Code2,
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
  const settings: NavGroup = {
    id: 'settings',
    label: 'Settings',
    items: [...SETTINGS_ITEMS, ...(devMode ? [DEVELOPER_SETTINGS_ITEM] : []), HELP_ITEM],
  };
  return {
    top: [STUDIO_GROUP],
    bottom: devMode ? [DEVELOPER_GROUP, settings] : [settings],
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

  if (path === '/settings/insights' || path.startsWith('/settings/insights/')) {
    return 'insights';
  }

  if (path === '/settings/about' || path.startsWith('/settings/about/')) {
    return 'about';
  }

  if (path === '/settings/developer' || path.startsWith('/settings/developer/')) {
    return 'developer-settings';
  }

  if (path.startsWith('/settings')) {
    return 'general';
  }

  if (path === '/help' || path.startsWith('/help/')) {
    return 'help';
  }

  if (path === '/progress-test') {
    return 'progress-test';
  }

  if (path === '/event-stream') {
    return 'event-stream';
  }

  return 'library';
}

/** Where a row goes. Help opens on the topic for the screen you are leaving. */
export function getNavTarget(item: NavItem, pathname: string): string {
  if (item.id !== 'help') return item.path;
  if (pathname === '/help' || pathname.startsWith('/help/')) return pathname;
  const topic = topicForScreen(pathname);
  return topic ? `${item.path}/${topic}` : item.path;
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
