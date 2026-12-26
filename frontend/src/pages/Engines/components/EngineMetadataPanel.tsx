import React from 'react';
import { KeyRound, CircleHelp, Cloud, ExternalLink, TriangleAlert } from 'lucide-react';
import type { TtsEngine } from '@/types';
import { getEngineUi } from '@/pages/Settings/settingsRouteHelpers';
import { safeHttpUrl } from '@/utils/safeUrl';

/** `x-ui.links`: extra `{label, url}` links shown beside the help link; anything else is dropped. */
function extraLinks(ui: any): Array<{ label: string; url: string }> {
  if (!Array.isArray(ui?.links)) return [];
  return ui.links.flatMap((link: any) => {
    const url = safeHttpUrl(link?.url);
    const label = typeof link?.label === 'string' ? link.label.trim() : '';
    return url && label ? [{ label, url }] : [];
  });
}

const linkStyle: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: '0.45rem', color: 'var(--action-primary)', textDecoration: 'none', fontWeight: 900, fontSize: 'var(--type-callout)', padding: '0.55rem 0.75rem', borderRadius: '999px', border: '1px solid var(--accent-focus-ring)', background: 'var(--surface-glass-white)', boxShadow: 'var(--shadow-sm)' };

export const EngineMetadataPanel: React.FC<{
  engine: TtsEngine;
  schema: any;
  getBadgeStyles: (tone: 'blue' | 'yellow' | 'gray' | 'red') => React.CSSProperties;
  unframed?: boolean;
}> = ({ engine, schema, getBadgeStyles, unframed }) => {
  const ui = getEngineUi(schema);
  const helpUrl = safeHttpUrl(ui?.help_url);
  const links = extraLinks(ui);
  const helpLabel = ui?.help_label || 'Open instructions';
  const panelTitle = ui?.panel_title || `${engine.display_name} Settings`;
  const summary = ui?.summary || schema?.description || engine.homepage || '';
  const privacyNotice = ui?.privacy_notice;
  const privacyTone = ui?.privacy_tone === 'warning' ? 'warning' : 'info';
  const showPanel = Boolean(summary || helpUrl || links.length || privacyNotice || !engine.verified)
    && ui?.hidden !== true
    && !(ui?.hide_metadata_when_verified === true && engine.verified)
    && !(ui?.hide_metadata_when_not_ready === true && engine.status !== 'ready')
    && !(ui?.hide_metadata_when_unverified === true && !engine.verified);

  if (!showPanel) {
    return null;
  }

  return (
    <div style={{
      marginBottom: unframed ? '0' : '1rem',
      padding: unframed ? '0' : '1rem',
      borderRadius: unframed ? '0' : '16px',
      border: unframed ? 'none' : '1px solid var(--accent-tint-border)',
      background: unframed ? 'transparent' : 'linear-gradient(180deg, var(--surface-tinted-light), var(--surface))'
    }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '1rem', marginBottom: '0.9rem' }}>
        <div style={{ display: 'flex', gap: '0.7rem', alignItems: 'flex-start' }}>
          <div style={{ width: 30, height: 30, borderRadius: '10px', display: 'grid', placeItems: 'center', color: 'var(--action-primary)', background: 'var(--accent-tint-bg)', flexShrink: 0 }}>
            <KeyRound size={16} />
          </div>
          <div>
            <h4 style={{ margin: 0, fontSize: 'var(--type-body)', fontWeight: 900, color: 'var(--text-primary)' }}>{panelTitle}</h4>
            {summary && (
              <p style={{ margin: '0.25rem 0 0 0', fontSize: 'var(--type-callout)', lineHeight: 1.6, color: 'var(--text-secondary)' }}>
                {summary}
              </p>
            )}
          </div>
        </div>
        {!engine.verified && (
          <span style={{ borderRadius: '999px', padding: '0.3rem 0.7rem', fontSize: 'var(--type-micro)', fontWeight: 900, letterSpacing: '0.02em', ...getBadgeStyles('yellow') }}>
            Verification required
          </span>
        )}
      </div>

      {(helpUrl || links.length > 0) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.9rem' }}>
          {helpUrl && (
            <a href={helpUrl} target="_blank" rel="noreferrer" style={linkStyle}>
              <CircleHelp size={14} />
              {helpLabel}
            </a>
          )}
          {links.map((link, index) => (
            <a key={`${index}-${link.url}`} href={link.url} target="_blank" rel="noopener noreferrer" style={linkStyle}>
              <ExternalLink size={14} />
              {link.label}
            </a>
          ))}
        </div>
      )}

      {privacyNotice && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '8px',
            padding: '10px 12px',
            borderRadius: '10px',
            border: privacyTone === 'warning' ? '1px solid var(--warning-tint-border)' : '1px solid var(--accent-tint-border)',
            background: privacyTone === 'warning' ? 'var(--warning-tint-bg)' : 'var(--surface-tinted-light)',
            color: privacyTone === 'warning' ? 'var(--warning-text)' : 'var(--text-secondary)',
            fontSize: 'var(--type-caption)',
            lineHeight: 1.5,
            marginBottom: '0.9rem',
          }}
        >
          {privacyTone === 'warning' ? <TriangleAlert size={14} style={{ marginTop: '2px', flexShrink: 0 }} /> : <Cloud size={14} style={{ marginTop: '2px', flexShrink: 0 }} />}
          <span>{privacyNotice}</span>
        </div>
      )}
    </div>
  );
};
