import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { TtsEngine } from '@/types';
import { summarizeNoEngine } from '@/pages/Engines/components/engineStatus';
import { MODEL_LOADING_NOTE, verifyLoadsModel } from '@/utils/engineVerification';
import { FirstStartSpinner } from '@/components/FirstStartNote';
import { downloadSizeText, firstStartEngine } from '@/utils/firstStart';
import '@/pages/Settings/components/SettingsComponents.css';

interface NoEngineBannerProps {
  engines: TtsEngine[];
  /**
   * Turns the engine on, verifying it first when `verifyFirst`; resolves
   * when the engine list is fresh again.
   */
  onTurnOn: (engine: TtsEngine, verifyFirst: boolean) => Promise<void>;
  /** Runs a failed first-start check again. */
  onRetry: (engine: TtsEngine) => Promise<void>;
  /** Records that the engine stays off, so its failed check stops being shown. */
  onLeaveOff?: (engine: TtsEngine) => Promise<void>;
}

const FirstStartBanner: React.FC<{
  engine: TtsEngine;
  /** Another engine is on, so some voices can speak already. */
  othersSpeak: boolean;
  onRetry: (engine: TtsEngine) => Promise<void>;
  onLeaveOff?: (engine: TtsEngine) => Promise<void>;
}> = ({ engine, othersSpeak, onRetry, onLeaveOff }) => {
  const failed = engine.first_start?.state === 'failed';
  const size = downloadSizeText(engine);
  return (
    <section
      className={`settings-callout${failed ? '' : ' settings-callout--calm'}`}
      aria-labelledby="first-start-title"
      data-testid="first-start-banner"
    >
      {!failed && <FirstStartSpinner size={18} />}
      <div className="settings-callout__text" role="status">
        <strong id="first-start-title" className="settings-callout__title">
          {engine.display_name}{failed ? " couldn't get ready" : ' is getting ready'}
        </strong>
        <span className="settings-callout__detail">
          {failed
            ? `Its first check failed${othersSpeak ? '' : ", so voices can't speak yet"}. Check your internet connection and free disk space, then try again.`
            : `It turns on by itself.${size ? ` The first time, it downloads a voice model of ${size}.` : ''} You can add books and text while you wait.`}
        </span>
      </div>
      {failed && (
        <span className="settings-callout__actions">
          {onLeaveOff && (
            <button type="button" className="settings-row-btn" onClick={() => void onLeaveOff(engine)}>
              Leave it off
            </button>
          )}
          <button type="button" className="settings-row-btn settings-row-btn--primary" onClick={() => void onRetry(engine)}>
            Try again
          </button>
        </span>
      )}
    </section>
  );
};

/**
 * The banner at the top of the Engines pane when no engine that speaks is
 * on (M5), with the one-click fix. It names the cause the blocked states
 * elsewhere (Voices, the chapter editor) point back to.
 */
export const NoEngineBanner: React.FC<NoEngineBannerProps> = ({ engines, onTurnOn, onRetry, onLeaveOff }) => {
  const [busy, setBusy] = useState(false);
  const starting = firstStartEngine(engines);
  // Studio is already turning this one on, so there is nothing to offer but waiting or trying again.
  if (starting) return <FirstStartBanner engine={starting} othersSpeak={!summarizeNoEngine(engines)} onRetry={onRetry} onLeaveOff={onLeaveOff} />;
  const summary = summarizeNoEngine(engines);
  if (!summary) return null;
  const { fix, verifyFirst } = summary;
  const name = fix ? fix.display_name || fix.engine_id : '';

  const handleFix = async () => {
    if (!fix) return;
    setBusy(true);
    try {
      await onTurnOn(fix, verifyFirst);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="settings-callout" aria-labelledby="no-engine-title" data-testid="no-engine-banner">
      <div className="settings-callout__text" role="status">
        <strong id="no-engine-title" className="settings-callout__title">No engine is on</strong>
        <span className="settings-callout__detail">{summary.detail}</span>
        {busy && verifyFirst && verifyLoadsModel(fix) && (
          <span className="settings-callout__detail">{MODEL_LOADING_NOTE}</span>
        )}
      </div>
      {fix && (
        <button type="button" className="settings-row-btn settings-row-btn--primary" onClick={handleFix} disabled={busy}>
          {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
          {busy && verifyFirst ? `Checking ${name}…` : `Turn on ${name}`}
        </button>
      )}
    </section>
  );
};
