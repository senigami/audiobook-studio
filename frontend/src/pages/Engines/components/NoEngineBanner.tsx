import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { TtsEngine } from '@/types';
import { summarizeNoEngine } from '@/pages/Engines/components/engineStatus';
import { MODEL_LOADING_NOTE, verifyLoadsModel } from '@/utils/engineVerification';
import '@/pages/Settings/components/SettingsComponents.css';

interface NoEngineBannerProps {
  engines: TtsEngine[];
  /**
   * Turns the engine on, verifying it first when `verifyFirst`; resolves
   * when the engine list is fresh again.
   */
  onTurnOn: (engine: TtsEngine, verifyFirst: boolean) => Promise<void>;
}

/**
 * The banner at the top of the Engines pane when no engine that speaks is
 * on (M5), with the one-click fix. It names the cause the blocked states
 * elsewhere (Voices, the chapter editor) point back to.
 */
export const NoEngineBanner: React.FC<NoEngineBannerProps> = ({ engines, onTurnOn }) => {
  const [busy, setBusy] = useState(false);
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
