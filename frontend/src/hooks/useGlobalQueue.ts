import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { usePendingDeletes, type PendingDeletes } from '@/hooks/usePendingDeletes';
import { api } from '@/api';
import { emitToast } from '@/utils/toast';
import { ACTIVE_STATUSES, isPendingJobStatus, isRunningJobStatus } from '@/utils/jobStatus';
import { stopRenderConfirmCopy } from '@/utils/stopRenderConfirm';
import type { ProcessingQueueItem } from '@/types';
import { setProgressPaused } from '@/components/progress/progressClock';
import { releasePendingQueueRemoval, setPendingQueueRemovals } from '@/store/queueRemovals';

/**
 * `pendingDeletes`: a host that outlives this view (the queue slide-out)
 * passes its own `usePendingDeletes()`, so closing the view keeps the undo
 * window running instead of sending the removal at once. That host then
 * publishes its hidden rows itself.
 */
export const useGlobalQueue = (
    initialQueue: ProcessingQueueItem[],
    paused: boolean,
    onRefresh?: () => void,
    pendingDeletes?: PendingDeletes,
) => {
    const [queue, setQueue] = useState<ProcessingQueueItem[]>(initialQueue);
    const [localPaused, setLocalPaused] = useState(paused);
    const [hoveredJobId, setHoveredJobId] = useState<string | null>(null);
    const [showHistory, setShowHistory] = useState(false);
    const [confirmConfig, setConfirmConfig] = useState<{
        title: string;
        message: string;
        onConfirm: () => void | Promise<void>;
        isDestructive?: boolean;
        confirmText?: string;
        cancelText?: string;
    } | null>(null);

    const isDraggingRef = useRef(false);
    const dragTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const ownPendingDeletes = usePendingDeletes();
    const { hiddenIds, schedule: scheduleDelete } = pendingDeletes ?? ownPendingDeletes;
    const queueRef = useRef(queue);
    queueRef.current = queue;

    // The sidebar Queue count and the other queue view hide a row being
    // removed here too, so every queue view agrees the moment the user
    // removes it. Left in place on unmount: leaving the page sends the
    // pending removals.
    useEffect(() => {
        if (!pendingDeletes) setPendingQueueRemovals(hiddenIds);
    }, [hiddenIds, pendingDeletes]);

    // Sync local queue state with the incoming merged queue from the sync hook,
    // but ONLY when not dragging.
    useEffect(() => {
        if (!isDraggingRef.current) {
            setQueue(initialQueue);
        }
    }, [initialQueue]);

    useEffect(() => {
        return () => {
            if (dragTimeoutRef.current) clearTimeout(dragTimeoutRef.current);
        };
    }, []);


    const handleSetHoveredJobId = (id: string | null) => {
        if (!isDraggingRef.current) {
            setHoveredJobId(id);
        }
    };

    useEffect(() => {
        const handleGlobalMouseUp = () => {
            if (isDraggingRef.current) {
                setTimeout(() => {
                    if (isDraggingRef.current && !dragTimeoutRef.current) {
                        isDraggingRef.current = false;
                        if (onRefresh) onRefresh();
                    }
                }, 200);
            }
        };
        window.addEventListener('pointerup', handleGlobalMouseUp);
        return () => window.removeEventListener('pointerup', handleGlobalMouseUp);
    }, [onRefresh]);

    useEffect(() => {
        setLocalPaused(paused);
    }, [paused]);

    const handlePauseToggle = useCallback(async () => {
        const targetState = !localPaused;
        setLocalPaused(targetState);
        setProgressPaused(targetState);
        try {
            await api.toggleQueuePause(targetState);
            if (onRefresh) onRefresh();
        } catch (e) {
            console.error('Failed to toggle pause', e);
            setLocalPaused(!targetState);
            setProgressPaused(!targetState);
        }
    }, [localPaused, onRefresh]);

    const handleReorder = useCallback((newOrder: ProcessingQueueItem[]) => {
        setQueue(prev => {
            const nonQueued = prev.filter(q => !isPendingJobStatus(q.status));
            return [...nonQueued, ...newOrder];
        });
    }, []);

    const handleDragStart = useCallback(() => {
        isDraggingRef.current = true;
        if (dragTimeoutRef.current) clearTimeout(dragTimeoutRef.current);
        dragTimeoutRef.current = setTimeout(() => {
            isDraggingRef.current = false;
        }, 10000);
    }, []);

    const handleDragEnd = useCallback(async () => {
        if (dragTimeoutRef.current) {
            clearTimeout(dragTimeoutRef.current);
            dragTimeoutRef.current = null;
        }
        
        try {
            const queuedIds = queue.filter(q => isPendingJobStatus(q.status)).map(q => q.id);
            await api.reorderProcessingQueue(queuedIds);
            
            await new Promise(resolve => setTimeout(resolve, 300));
            
            if (onRefresh) onRefresh();
        } catch (e) {
            console.error('Failed to commit reorder:', e);
            if (onRefresh) onRefresh();
        } finally {
            setTimeout(() => {
                isDraggingRef.current = false;
            }, 100);
        }
    }, [queue, onRefresh]);

    // The real cancel/remove request, shared by the undo path and the
    // confirmed stop of a running render.
    const removeNow = useCallback(async (id: string, job: ProcessingQueueItem | undefined) => {
        const currentJob = queueRef.current.find(q => q.id === id) ?? job;
        if (currentJob?.chapter_id && currentJob.status !== 'done' && currentJob.status !== 'failed' && currentJob.status !== 'cancelled') {
            try {
                await api.cancelChapterGeneration(currentJob.chapter_id);
            } catch (e) {
                console.warn('Could not cancel chapter job, removing from queue anyway', e);
            }
        }
        await api.removeProcessingQueue(id);
        // Drop it locally too: the refresh has not landed yet.
        setQueue(prev => prev.filter(q => q.id !== id));
        if (onRefresh) onRefresh();
    }, [onRefresh]);

    const stopRunningNow = useCallback(async (id: string, job: ProcessingQueueItem | undefined, title: string) => {
        // The render may have ended while the dialog was open: there is
        // nothing left to stop, and its history row stays.
        const current = queueRef.current.find(q => q.id === id);
        if (!current || !ACTIVE_STATUSES.has(current.status)) return;
        try {
            await removeNow(id, job);
        } catch (e) {
            console.error(`Couldn't stop ${title}`, e);
            emitToast(`Couldn't stop ${title}`, {
                label: 'Try again',
                onClick: () => { void stopRunningNow(id, job, title); },
            }, { tone: 'error', detail: 'It may still be rendering.' });
        }
    }, [removeNow]);

    const handleRemove = useCallback((id: string) => {
        const job = queueRef.current.find(q => q.id === id);
        const title = job?.custom_title || job?.chapter_title || 'Job';

        // A render that has started stops at once, after a confirmation:
        // an undo window would keep it rendering for ten more seconds.
        if (job && isRunningJobStatus(job.status)) {
            setConfirmConfig({
                ...stopRenderConfirmCopy(title, Boolean(job.chapter_id)),
                onConfirm: () => stopRunningNow(id, job, title),
            });
            return;
        }

        // A row still waiting to start hides at once, the request waits for
        // the undo window, and it still runs if the user leaves the page (see
        // usePendingDeletes).
        scheduleDelete(id, {
            message: `Removed ${title}`,
            failureMessage: `Couldn't remove ${title}`,
            run: async () => {
                try {
                    await removeNow(id, job);
                } catch (e) {
                    releasePendingQueueRemoval(id);
                    throw e;
                }
            },
        });
    }, [scheduleDelete, removeNow, stopRunningNow]);

    const handleClearCompleted = async () => {
        try {
            await api.clearCompletedJobs();
            if (onRefresh) onRefresh();
        } catch (e) {
            console.error(e);
        }
    };

    const handleClearAll = useCallback(() => {
        setConfirmConfig({
            title: 'Clear Queue',
            message: 'Are you sure you want to clear all items from the queue? This will cancel any running jobs.',
            isDestructive: true,
            confirmText: 'Clear All',
            onConfirm: async () => {
                try {
                    await api.clearProcessingQueue();
                    if (onRefresh) onRefresh();
                } catch (e) {
                    console.error('Failed to clear the queue', e);
                    emitToast("Couldn't clear the queue", { label: 'Try again', onClick: handleClearAll }, { tone: 'error', detail: 'Nothing was removed.' });
                } finally {
                    setConfirmConfig(null);
                }
            }
        });
    }, [onRefresh]);

    const visibleQueue = useMemo(
        () => (hiddenIds.size ? queue.filter(q => !hiddenIds.has(q.id)) : queue),
        [queue, hiddenIds]
    );

    return {
        queue: visibleQueue,
        localPaused,
        hoveredJobId,
        setHoveredJobId: handleSetHoveredJobId,
        showHistory,
        setShowHistory,
        confirmConfig,
        setConfirmConfig,
        handlePauseToggle,
        handleReorder,
        handleRemove,
        handleClearCompleted,
        handleClearAll,
        handleDragStart,
        handleDragEnd
    };
};
