import React from 'react';

export const getBadgeStyles = (tone: 'blue' | 'yellow' | 'gray' | 'red'): React.CSSProperties => {
  if (tone === 'blue') {
    return { color: 'var(--cloud-color)', background: 'var(--cloud-tint-bg)', border: '1px solid var(--accent-tint-border)' };
  }
  if (tone === 'yellow') {
    return { color: 'var(--warning-text)', background: 'var(--warning-tint-bg)', border: '1px solid var(--warning-tint-border)' };
  }
  if (tone === 'red') {
    return { color: 'var(--error-text)', background: 'var(--error-tint-bg)', border: '1px solid var(--error-tint-border)' };
  }
  return { color: 'var(--text-muted)', background: 'var(--progress-badge-default)', border: '1px solid var(--progress-badge-border)' };
};

export const getEngineUi = (schema: any) => {
  const ui = schema?.['x-ui'];
  return ui && typeof ui === 'object' ? ui : null;
};
