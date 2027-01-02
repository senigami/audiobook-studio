import React from 'react';
import { Clock } from 'lucide-react';
import type { ProcessingQueueItem, Job } from '@/types';
import { useNow } from '@/hooks/useNow';
import { toProgressTime } from '@/components/progress/progressClock';
import { HAS_LIVE_ETA_STATUSES, isPendingJobStatus } from '@/utils/jobStatus';

interface QueueStatsProps {
    queue: ProcessingQueueItem[];
    jobs: Record<string, Job>;
}

export const QueueStats: React.FC<QueueStatsProps> = React.memo(({ queue, jobs }) => {
    // P6: use shared clock hook so N mounted instances share one interval.
    const now = useNow();

    const activeProcessing = queue.filter(q => isPendingJobStatus(q.status) || HAS_LIVE_ETA_STATUSES.has(q.status));
    
    if (activeProcessing.length === 0) return null;

    const totalSeconds = (() => {
        let total = 0;
        let hasUncalibrated = false;

        for (const q of activeProcessing) {
            const liveJob = Object.values(jobs).find(j => j.id === q.id);
            if (liveJob) {
                const p = liveJob.progress || 0;
                const startedAt = liveJob.started_at;
                const etaSeconds = liveJob.eta_seconds;

                // What is left as of the estimate's own time, the clock the row's bar counts on.
                const madeAt = liveJob.eta_updated_at ?? liveJob.updated_at;
                const countsFromEstimate = liveJob.eta_basis === 'remaining_from_update'
                    && HAS_LIVE_ETA_STATUSES.has(liveJob.status) && !!madeAt;

                if (etaSeconds !== undefined && etaSeconds !== null) {
                    if (countsFromEstimate && madeAt) {
                        const elapsed = (toProgressTime(now) - toProgressTime(madeAt * 1000)) / 1000;
                        total += Math.max(0, etaSeconds - Math.max(0, elapsed));
                    } else if (startedAt) {
                        const elapsed = (toProgressTime(now) - toProgressTime(startedAt * 1000)) / 1000;
                        total += Math.max(0, etaSeconds - elapsed);
                    } else {
                        total += etaSeconds * (1 - p);
                    }
                } else {
                    hasUncalibrated = true;
                    break;
                }
            } else {
                hasUncalibrated = true;
                break;
            }
        }

        return hasUncalibrated ? null : total;
    })();

    if (totalSeconds === null) return null;

    const formatETA = (total: number) => {
        if (total <= 0) return "Finishing...";
        
        const d = Math.floor(total / 86400);
        const h = Math.floor((total % 86400) / 3600);
        // Ceil the minutes so we don't show 0m until it's actually finished
        const m = Math.ceil((total % 3600) / 60);

        const parts = [];
        if (d > 0) parts.push(`${d}d`);
        if (h > 0) parts.push(`${h}h`);
        if (m > 0 || (d === 0 && h === 0)) parts.push(`${m}m`);
        
        return `${parts.join(' ')} remaining`;
    };

    return (
        <>
            <span style={{ width: '4px', height: '4px', borderRadius: '50%', background: 'var(--border)' }} />
            <div style={{ 
                display: 'flex', 
                alignItems: 'center', 
                gap: '6px', 
                color: 'var(--action-primary)', 
                fontSize: 'var(--type-callout)', 
                fontWeight: 600,
                background: 'var(--accent-tint)',
                padding: '2px 10px',
                borderRadius: '12px'
            }}>
                <Clock size={14} />
                <span>{formatETA(totalSeconds)}</span>
            </div>
        </>
    );
});
