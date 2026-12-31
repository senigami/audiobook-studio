import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Drawer } from '@/pages/Voices/components/VoiceUtils';
import { GlobalQueue } from '@/components/queue/GlobalQueue';
import { closeQueueDrawer, getQueueDrawerOpen, subscribeQueueDrawer, takeQueueDrawerReturnFocus } from '@/app/queueDrawerStore';
import { usePendingDeletes } from '@/hooks/usePendingDeletes';
import { registerRemovalSender, setPendingQueueRemovals } from '@/store/queueRemovals';
import type { Job, ProcessingQueueItem } from '@/types';

const QUEUE_SLIDE_OUT_REMOVALS = 'queue-slide-out';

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

  // On close, focus goes back to an opener that had lost it (Queue Remaining
  // is disabled while it queues), so it never lands on <body> (#610). Openers
  // that kept focus get it back from the drawer's own focus trap.
  const wasOpen = useRef(isOpen);
  useEffect(() => {
    if (wasOpen.current && !isOpen) {
      const el = takeQueueDrawerReturnFocus();
      if (el?.isConnected) el.focus();
    }
    wasOpen.current = isOpen;
  }, [isOpen]);

  // The host stays mounted while the slide-out comes and goes, so it owns the
  // undo window of a row removed here: closing the slide-out does not send
  // the removal early, and Undo still works. Its hidden rows are its own set
  // in the shared store, beside the Queue page's.
  const pendingDeletes = usePendingDeletes();
  useEffect(() => {
    setPendingQueueRemovals(pendingDeletes.hiddenIds, QUEUE_SLIDE_OUT_REMOVALS);
  }, [pendingDeletes.hiddenIds]);
  useEffect(() => registerRemovalSender(pendingDeletes.sendNow), [pendingDeletes.sendNow]);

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
        pendingDeletes={pendingDeletes}
      />
    </Drawer>
  );
}
