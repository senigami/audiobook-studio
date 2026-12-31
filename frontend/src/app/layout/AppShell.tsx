import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { Menu } from 'lucide-react';
import { useMatch } from 'react-router-dom';
import type { StudioShellState } from '@/app/navigation/model';
import type { Job, ProcessingQueueItem } from '@/types';
import { MobileNavDrawer } from '@/app/layout/MobileNavDrawer';
import { NavRail } from '@/app/layout/NavRail';
import { TopBar } from '@/app/layout/TopBar';
import { PlayerBar } from '@/app/layout/PlayerBar';
import { ToolbarSlotProvider } from '@/app/layout/ToolbarActions';
import { QueueDrawerHost } from '@/app/QueueDrawerHost';
import {
  getPendingQueueRemovals,
  subscribePendingQueueRemovals,
  withoutPendingRemovals,
} from '@/store/queueRemovals';

interface AppShellProps {
  children: React.ReactNode;
  queueCount?: number;
  shellState?: Pick<StudioShellState, 'navigation' | 'hydration'>;
  /** Live queue rows, job overlays and pause state for the queue slide-out. */
  queue?: ProcessingQueueItem[];
  jobs?: Record<string, Job>;
  paused?: boolean;
  queueLoading?: boolean;
  onRefreshQueue?: () => void;
}

const NO_QUEUE: ProcessingQueueItem[] = [];
const NO_REFRESH = () => {};

export const AppShell: React.FC<AppShellProps> = ({
  children,
  queueCount,
  shellState,
  queue,
  jobs,
  paused = false,
  queueLoading = false,
  onRefreshQueue = NO_REFRESH,
}) => {
  const [navOpen, setNavOpen] = useState(false);
  // Rows the user is removing on the Queue page leave the sidebar count
  // and the queue slide-out at the same moment.
  const removing = useSyncExternalStore(subscribePendingQueueRemovals, getPendingQueueRemovals, getPendingQueueRemovals);
  const shellQueue = useMemo(
    () => withoutPendingRemovals(queue ?? NO_QUEUE, queueCount, removing),
    [queue, queueCount, removing],
  );
  // The window toolbar's trailing slot, where a page puts its own controls.
  const [toolbarSlot, setToolbarSlot] = useState<HTMLElement | null>(null);
  // The chapter editor fills the content column edge to edge, like a
  // document window: its toolbar is the window toolbar (M3).
  const inChapterEditor = Boolean(useMatch('/book/:bookId/chapter/:chapterId'));
  // Voices is a split view (list beside editor, M4): it fills the column
  // too, and each side scrolls on its own.
  const inVoices = Boolean(useMatch('/voices/*'));
  const flush = inChapterEditor || inVoices;

  const mobileNavButton = (
    <button
      type="button"
      className="burger"
      aria-label="Open navigation"
      aria-expanded={navOpen}
      onClick={() => setNavOpen((open) => !open)}
    >
      <Menu aria-hidden="true" size={20} />
    </button>
  );

  return (
    <div
      data-testid="layout-root"
      data-shell-hydration={shellState?.hydration.status || 'unknown'}
      style={{ display: 'flex', flexDirection: 'column', height: '100dvh', width: '100vw', overflow: 'hidden', backgroundColor: 'var(--bg)' }}
    >
      {/* The sidebar runs the full height; the window toolbar (TopBar) sits
          at the top of the content column beside it, as in a macOS window.
          shell-grid + PlayerBar are flex children of the root column, so the
          docked PlayerBar never covers content (see core.css). */}
      <div className="shell-grid">
        <a
          href="#main-content"
          className="skip-link"
          onClick={(event) => {
            // Moves focus without leaving a hash in the address.
            event.preventDefault();
            document.getElementById('main-content')?.focus();
          }}
        >
          Skip to content
        </a>
        <NavRail queueCount={shellQueue.queueCount} />

        <div className="shell-column">
          <TopBar mobileNavButton={mobileNavButton} shellState={shellState} actionsRef={setToolbarSlot} />

          <div className="shell-column__scroll">
            {flush ? (
              <main id="main-content" tabIndex={-1} className={`shell-main shell-main--flush${inVoices ? ' shell-main--fill' : ''}`}>
                <ToolbarSlotProvider value={toolbarSlot}>{children}</ToolbarSlotProvider>
              </main>
            ) : (
              <main
                id="main-content"
                tabIndex={-1}
                className="mobile-padding"
                style={{
                  flex: 1,
                  width: '100%',
                  position: 'relative',
                  display: 'flex',
                  flexDirection: 'column',
                  padding: '3rem 2.5rem',
                }}
              >
                <div style={{ maxWidth: '1600px', width: '100%', margin: '0 auto' }}>
                  <ToolbarSlotProvider value={toolbarSlot}>{children}</ToolbarSlotProvider>
                </div>
              </main>
            )}
          </div>
        </div>
      </div>

      <PlayerBar />

      <MobileNavDrawer open={navOpen} onClose={() => setNavOpen(false)} queueCount={shellQueue.queueCount} />

      {/* The queue slide-out, opened by the Queue items above and by pages. */}
      <QueueDrawerHost
        paused={paused}
        jobs={jobs}
        queue={shellQueue.queue}
        loading={queueLoading}
        onRefresh={onRefreshQueue}
      />
    </div>
  );
};
