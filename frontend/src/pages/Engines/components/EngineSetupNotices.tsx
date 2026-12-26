import React from 'react';
import { Cloud, ShieldAlert } from 'lucide-react';
import type { TtsEngine } from '@/types';
import '@/pages/Engines/components/EngineCard.css';

interface EngineSetupNoticesProps {
  engine: TtsEngine;
  setupMessage: string;
  dependencyMessage: string;
  needsDependencyInstall: boolean;
}

/** The cloud privacy note and the "Setup required" notice in an open engine row. */
export const EngineSetupNotices: React.FC<EngineSetupNoticesProps> = ({
  engine: displayEngine,
  setupMessage,
  dependencyMessage,
  needsDependencyInstall,
}) => {
  const uiMetadata = displayEngine.settings_schema?.['x-ui'];
  return (
    <>
      {displayEngine.cloud && (
        <div
          style={{
            marginBottom: '1.25rem',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '0.6rem',
            padding: '0.85rem',
            borderRadius: '12px',
            border: `1px solid ${uiMetadata?.privacy_tone === 'warning' ? 'var(--warning-tint-border)' : 'var(--border)'}`,
            background: uiMetadata?.privacy_tone === 'warning' ? 'var(--warning-tint-bg)' : 'var(--surface-dim)',
            color: uiMetadata?.privacy_tone === 'warning' ? 'var(--warning-text)' : 'var(--text-secondary)',
            fontSize: 'var(--type-callout)',
          }}
        >
          <Cloud size={16} style={{ marginTop: '0.1rem', flexShrink: 0 }} />
          <span>Privacy: cloud engines may send text and optional reference audio to external servers.</span>
        </div>
      )}

      {(setupMessage || dependencyMessage || displayEngine.status === 'needs_setup') && (
        <div className="engine-setup-notice">
          <ShieldAlert size={16} style={{ marginTop: '0.1rem', flexShrink: 0 }} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <strong className="engine-setup-notice__title">Setup required</strong>
            <span>
              {setupMessage || 'This engine is waiting on a setup step before it can be used.'}
            </span>
            {dependencyMessage && (
              <div style={{ marginTop: '0.2rem', padding: '0.4rem 0.6rem', background: 'var(--surface-dim)', borderRadius: '6px', fontSize: 'var(--type-caption)', fontStyle: 'italic' }}>
                Missing: {dependencyMessage}
              </div>
            )}
            {needsDependencyInstall && (
              <span style={{ marginTop: '0.4rem' }}>
                Install Deps installs the Python packages listed for this engine in the same environment Studio is running in.
              </span>
            )}
            {displayEngine.verified === false && !displayEngine.settings_schema?.['x-ui']?.hide_verification_guidance && (
              <span>
                {displayEngine.display_name} verification uses your Default Voice from General settings as the reference sample.
              </span>
            )}
          </div>
        </div>
      )}
    </>
  );
};
