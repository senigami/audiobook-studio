import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, CircleAlert } from 'lucide-react';
import { api } from '@/api';
import type { AttentionChapter, ProcessingQueueItem } from '@/types';
import './NeedsAttention.css';

type Row = AttentionChapter & { projectId: string; projectName: string };

const SHOWN = 3;

function detail(row: Row): string {
  if (!row.failed_lines) return 'The render did not finish';
  return `${row.failed_lines} of ${row.total_lines} ${row.total_lines === 1 ? 'line' : 'lines'} failed`;
}

/** Chapters that still have a failed render or line, newest first. `queue` says when to look again. */
export const NeedsAttention: React.FC<{ queue: ProcessingQueueItem[] }> = ({ queue }) => {
  const [rows, setRows] = useState<Row[]>([]);
  const [showAll, setShowAll] = useState(false);
  const firstNewRef = useRef<HTMLAnchorElement | null>(null);

  // Progress ticks change the queue many times a second; only a status change can change this list.
  const statuses = queue.map((job) => `${job.id}:${job.status}`).sort().join('|');

  useEffect(() => {
    let cancelled = false;
    void api.fetchProjects()
      .then((projects) => {
        if (cancelled || !Array.isArray(projects)) return;
        setRows(projects
          .flatMap((project) => (project.needs_attention ?? []).map((chapter) => ({ ...chapter, projectId: project.id, projectName: project.name })))
          .sort((a, b) => b.failed_at - a.failed_at));
      })
      .catch((error) => console.error('Failed to load chapters that need attention', error));
    return () => { cancelled = true; };
  }, [statuses]);

  useEffect(() => {
    if (showAll) firstNewRef.current?.focus();
  }, [showAll]);

  if (rows.length === 0) return null;
  const visible = showAll ? rows : rows.slice(0, SHOWN);

  return (
    <section className="needs-attention" aria-labelledby="needs-attention-title">
      <h3 id="needs-attention-title" className="queue-section-label needs-attention__title">Needs attention</h3>
      <ul className="needs-attention__group">
        {visible.map((row, index) => (
          <li key={row.chapter_id}>
            <Link
              ref={index === SHOWN ? firstNewRef : undefined}
              to={`/book/${row.projectId}/chapter/${row.chapter_id}`}
              className="needs-attention__row"
            >
              <span className="needs-attention__mark"><CircleAlert size={18} aria-hidden="true" /></span>
              <span className="needs-attention__text">
                <strong>{row.title}</strong>
                <span>{row.projectName} · {detail(row)}</span>
              </span>
              <ChevronRight size={18} aria-hidden="true" className="needs-attention__chevron" />
            </Link>
          </li>
        ))}
        {!showAll && rows.length > SHOWN && (
          <li>
            <button type="button" className="needs-attention__row needs-attention__more" onClick={() => setShowAll(true)}>
              Show all {rows.length}
            </button>
          </li>
        )}
      </ul>
    </section>
  );
};
