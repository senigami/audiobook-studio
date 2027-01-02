import { useEffect, useId, useRef, useState } from 'react';
import { api } from '@/api';
import { useStudioSocketConnection } from '@/hooks/useStudioSocketConnection';
import type { InterruptedJob } from '@/types';

// The server is still settling what the restart interrupted.
const ASK_AGAIN_MS = 2000;
// A request that keeps failing is tried less and less often, up to this.
const MAX_RETRY_MS = 30000;

const KIND_LABEL: Record<string, string> = {
  synthesis: 'Render',
  api_synthesis: 'API render',
  sample_build: 'Voice sample',
  sample_test: 'Voice test',
};

function detailOf(job: InterruptedJob): string {
  const kind = KIND_LABEL[job.kind] ?? 'Job';
  // No figure is shown when Studio has none on record.
  return job.percent_complete == null ? kind : `${kind}, ${job.percent_complete}% done`;
}

/**
 * Asks once, after a restart, whether the jobs that were cut off should carry
 * on or be dropped. Shown only when Studio is set to ask and is holding jobs.
 */
export function InterruptedJobsPrompt() {
  const [jobs, setJobs] = useState<InterruptedJob[]>([]);
  const [busy, setBusy] = useState<'resume' | 'discard' | null>(null);
  const [failed, setFailed] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const askedRef = useRef(false);
  const answersRef = useRef(0);
  const titleId = useId();

  // Asked on load and again each time the connection comes back: a tab left
  // open across a restart must still get the question.
  const connected = useStudioSocketConnection();
  useEffect(() => {
    if (!connected && askedRef.current) return undefined;
    askedRef.current = true;
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retryMs = ASK_AGAIN_MS;
    // A list that arrives after Resume or Discard is out of date.
    const answers = answersRef.current;
    const stale = () => !current || answersRef.current !== answers;
    const ask = () => {
      api.getInterruptedJobs().then(
        (found) => {
          if (stale()) return;
          retryMs = ASK_AGAIN_MS;
          setJobs(found.jobs);
          if (!found.ready) timer = setTimeout(ask, ASK_AGAIN_MS);
        },
        () => {
          if (stale()) return;
          timer = setTimeout(ask, retryMs);
          retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
        },
      );
    };
    ask();
    return () => { current = false; clearTimeout(timer); };
  }, [connected]);

  const open = jobs.length > 0;
  const show = () => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  };
  useEffect(() => {
    if (open) show();
  }, [open]);

  if (!open) return null;

  const answer = async (action: 'resume' | 'discard') => {
    setBusy(action);
    setFailed(false);
    answersRef.current += 1;
    try {
      await api.answerInterruptedJobs(action);
      // Again: a reconnect while this was being sent asked for the old list.
      answersRef.current += 1;
      setJobs([]);
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };

  const count = jobs.length;
  return (
    <dialog
      ref={dialogRef}
      className="interrupted-jobs"
      aria-labelledby={titleId}
      // The jobs stay held until one of the two answers is given.
      onCancel={(event) => event.preventDefault()}
      // A second Escape closes a modal dialog in Chrome even when cancel is prevented.
      onClose={show}
    >
      <h2 id={titleId} className="interrupted-jobs__title">Pick up where you left off?</h2>
      <p className="interrupted-jobs__message">
        Studio closed while {count === 1 ? 'a job was' : `${count} jobs were`} still going. Finished audio is kept either way.
      </p>
      <ul className="interrupted-jobs__list">
        {jobs.map((job) => (
          <li key={job.id} className="interrupted-jobs__row">
            <span className="interrupted-jobs__name">{job.title}</span>
            <span className="interrupted-jobs__detail">{detailOf(job)}</span>
          </li>
        ))}
      </ul>
      {failed && <p className="interrupted-jobs__error" role="alert">That didn’t go through. Try again.</p>}
      <div className="interrupted-jobs__actions">
        <button type="button" className="btn-ghost" disabled={busy !== null} onClick={() => answer('discard')}>
          Discard
        </button>
        <button type="button" className="btn-primary" disabled={busy !== null} onClick={() => answer('resume')}>
          Resume
        </button>
      </div>
    </dialog>
  );
}
