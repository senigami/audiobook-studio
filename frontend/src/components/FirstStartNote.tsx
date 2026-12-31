import React from 'react';
import { Link } from 'react-router-dom';
import { Loader2, TriangleAlert } from 'lucide-react';
import type { TtsEngine } from '@/types';
import { summarizeNoEngine } from '@/pages/Engines/components/engineStatus';
import '@/components/FirstStartNote.css';

export const FirstStartSpinner: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <Loader2 size={size} className="animate-spin first-start-spin" aria-hidden="true" />
);

/**
 * Says that voices are waiting on an engine's first check, in place of advice to
 * turn it on. Calm while there is nothing to do; amber once the check failed.
 */
export const FirstStartNote: React.FC<{
  engine: TtsEngine;
  /** Every engine, so a failed check says whether other voices still speak. */
  engines: TtsEngine[] | undefined;
}> = ({ engine, engines }) => {
  const failed = engine.first_start?.state === 'failed';
  const othersSpeak = !summarizeNoEngine(engines ?? []);
  return (
    <div className={`first-start-note${failed ? ' first-start-note--failed' : ''}`} data-testid="first-start-note">
      {failed
        ? <TriangleAlert size={18} aria-hidden="true" className="first-start-note__icon" />
        : <FirstStartSpinner size={18} />}
      <div className="first-start-note__text">
        <div role="status">
          <strong className="first-start-note__title">
            {engine.display_name}{failed ? " couldn't get ready" : ' is getting ready'}
          </strong>
          <span className="first-start-note__detail">
            {failed ? `${othersSpeak ? `${engine.display_name} voices` : 'Voices'} can't speak yet.` : 'Voices turn on by themselves. You can add characters and text now.'}
          </span>
        </div>
        {failed && <Link to="/engines" className="first-start-link">Open Engines</Link>}
      </div>
    </div>
  );
};
