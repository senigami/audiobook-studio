import React from 'react';
import { Reorder, useDragControls } from 'framer-motion';
import { Trash2, GripVertical, Clock } from 'lucide-react';
import type { ProcessingQueueItem } from '@/types';
import { formatQueueContext } from '@/utils/queueLabels';

interface ReorderableQueueItemProps {
    /** Keyboard reorder: called with the job and -1 (up) or +1 (down). */
    onMove?: (jobId: string, delta: -1 | 1) => void;
    job: ProcessingQueueItem;
    formatJobTitle: (job: any) => string;
    handleRemove: (id: string) => void;
    handleDragStart: () => void;
    handleDragEnd: () => void;
    compact?: boolean;
    engines?: import('@/types').TtsEngine[];
}

export const ReorderableQueueItem: React.FC<ReorderableQueueItemProps> = React.memo(({
    job,
    formatJobTitle,
    handleRemove,
    handleDragStart,
    handleDragEnd,
    compact = false,
    engines = [],
    onMove
}) => {
    const dragControls = useDragControls();
    const jobTitle = formatJobTitle(job);
    const [isHovered, setIsHovered] = React.useState(false);
    const [isDragging, setIsDragging] = React.useState(false);

    const onStart = () => {
        setIsDragging(true);
        handleDragStart();
    };

    const onEnd = () => {
        setIsDragging(false);
        setIsHovered(false);
        handleDragEnd();
    };

    // Row focused, Option+Up / Option+Down moves it (plain arrows stay free).
    const onRowKeyDown = (e: React.KeyboardEvent) => {
        if (!onMove || e.target !== e.currentTarget || !e.altKey) return;
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        onMove(job.id, e.key === 'ArrowUp' ? -1 : 1);
    };

    return (
        <Reorder.Item
            value={job}
            data-testid={`queue-item-${job.id}`}
            dragListener={false}
            tabIndex={0}
            aria-description="Press Option and Up or Down arrow to move this job"
            onKeyDown={onRowKeyDown}
            dragControls={dragControls}
            onMouseEnter={() => !isDragging && setIsHovered(true)}
            onMouseLeave={() => !isDragging && setIsHovered(false)}
            onPointerUp={onEnd} // Final safety fallback
            animate={{
                scale: isDragging ? 1.01 : 1,
                boxShadow: isDragging ? 'var(--shadow-lg)' : (isHovered ? 'var(--shadow-md)' : 'none'),
                zIndex: isDragging ? 100 : (isHovered ? 10 : 1),
            }}
            transition={{ duration: isDragging ? 0 : 0.2 }}
            style={{
                background: 'var(--surface)',
                borderRadius: compact ? '10px' : '12px',
                padding: compact ? '0.5rem 0.75rem' : '1rem 1.25rem',
                border: '1px solid var(--border)',
                display: 'flex',
                alignItems: 'center',
                gap: compact ? '0.75rem' : '1.25rem',
                cursor: 'default',
                position: 'relative',
                userSelect: 'none'
            }}
            onDragStart={onStart}
            onDragEnd={onEnd}
        >
            <div
                onPointerDown={(e) => dragControls.start(e)}
                style={{
                    color: 'var(--text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    cursor: isDragging ? 'grabbing' : 'grab',
                    padding: '4px'
                }}
                title="Drag to reorder"
                aria-label={`Drag to reorder ${jobTitle}`}
                role="button"
                tabIndex={0}
            >
                <GripVertical size={18} strokeWidth={2} style={{ pointerEvents: 'none' }} aria-hidden="true" />
            </div>
            <div style={{ width: compact ? '30px' : '36px', height: compact ? '30px' : '36px', borderRadius: '8px', background: 'var(--surface-alt)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
                <Clock size={compact ? 14 : 18} strokeWidth={2} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
                <h4 style={{ fontWeight: 600, fontSize: compact ? 'var(--type-callout)' : 'var(--type-body)', marginBottom: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{jobTitle}</h4>
                <div style={{ fontSize: compact ? 'var(--type-micro)' : 'var(--type-caption)', color: 'var(--text-secondary)', fontWeight: 500 }}>{formatQueueContext(job, engines)}</div>
                {job.status === 'waiting_for_resources' && (
                    <div style={{ fontSize: compact ? 'var(--type-micro)' : 'var(--type-caption)', color: 'var(--text-muted)' }}>Waiting to start</div>
                )}
            </div>
            <button
                onClick={(e) => { e.stopPropagation(); handleRemove(job.id); }}
                aria-label={`Remove ${jobTitle} from queue`}
                className="hover-bg-destructive"
                style={{
                    background: 'none',
                    border: 'none',
                    padding: '8px',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    color: isHovered ? 'var(--error)' : 'var(--text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transition: 'all 0.2s ease',
                    opacity: isHovered ? 1 : 0.6
                }}
            >
                <Trash2 size={16} strokeWidth={2} aria-hidden="true" />
            </button>
        </Reorder.Item>
    );
});
