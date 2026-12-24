import { useEffect, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Drawer } from '@/pages/Voices/components/VoiceUtils';
import { GlobalQueue } from '@/components/queue/GlobalQueue';
import { closeQueueDrawer, getQueueDrawerOpen, subscribeQueueDrawer } from '@/app/queueDrawerStore';
import type { Job, ProcessingQueueItem } from '@/types';

interface QueueDrawerHostProps {
  paused: boolean;
  jobs?: Record<string, Job>;
  queue: ProcessingQueueItem[];
  loading: boolean;
  onRefresh: () => void;
}

/**
 * The queue slide-out: the live queue in full (every job, its whole-chapter
 * bar, its segments, Pause and the cancel controls) over whatever page is
 * showing, so a render can be watched or stopped without leaving a book.
 * It is the Queue page's own GlobalQueue in its compact form, so its rows,
 * progress and the stop confirmation are the same code. "Show all" opens
 * the Queue page, which adds the history.
 */
export function QueueDrawerHost({ paused, jobs, queue, loading, onRefresh }: QueueDrawerHostProps) {
  const isOpen = useSyncExternalStore(subscribeQueueDrawer, getQueueDrawerOpen, getQueueDrawerOpen);
  const location = useLocation();
  const navigate = useNavigate();

  // A page change (Show all, Back) closes it.
  useEffect(() => {
    closeQueueDrawer();
  }, [location.pathname]);

  return (
    <Drawer isOpen={isOpen} onClose={closeQueueDrawer} title="Queue">
      <div className="queue-drawer__show-all-row">
        <button
          type="button"
          className="queue-drawer__show-all"
          onClick={() => {
            closeQueueDrawer();
            navigate('/queue');
          }}
        >
          Show all
        </button>
      </div>
      <GlobalQueue
        paused={paused}
        jobs={jobs}
        queue={queue}
        loading={loading}
        onRefresh={onRefresh}
        compact={true}
      />
    </Drawer>
  );
}
