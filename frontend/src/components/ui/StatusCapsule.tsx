import React from 'react';

export type StatusCapsuleTone = 'neutral' | 'success' | 'warning' | 'error';

/** Tinted background plus readable text for each tone; semantic tokens only, so light and dark both work. */
const TONE_STYLE: Record<StatusCapsuleTone, React.CSSProperties> = {
  neutral: { background: 'var(--surface-alt)', color: 'var(--text-muted)' },
  success: { background: 'var(--success-tint-bg)', color: 'var(--success-on-tint)' },
  warning: { background: 'var(--warning-tint-bg)', color: 'var(--warning-text)' },
  error: { background: 'var(--error-tint-bg)', color: 'var(--error-text)' },
};

interface StatusCapsuleProps {
  tone: StatusCapsuleTone;
  children: React.ReactNode;
  testId?: string;
}

/** A small tinted status capsule, as in the approved mockups (for example "Cancelled", "Off · 403"). */
export const StatusCapsule: React.FC<StatusCapsuleProps> = ({ tone, children, testId }) => (
  <span
    data-testid={testId}
    data-tone={tone}
    style={{
      ...TONE_STYLE[tone],
      display: 'inline-flex',
      alignItems: 'center',
      fontSize: 'var(--type-micro)',
      fontWeight: 600,
      lineHeight: 1.4,
      padding: '2px 10px',
      borderRadius: '999px',
      whiteSpace: 'nowrap',
    }}
  >
    {children}
  </span>
);
