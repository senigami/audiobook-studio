/**
 * styleguide.test.tsx — tests for parseTokens and StyleguidePage.
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { parseTokens } from '@/demo/styleguide/parseTokens';

// ---------------------------------------------------------------------------
// Mock CSS module imports used by StyleguidePage
// ---------------------------------------------------------------------------

vi.mock('@/theme/tokens.css?raw', () => ({
  default: `:root {
  --bg: #f8fafc;
  --surface: #ffffff;
  --accent: #2b6eff; /* brand blue */
  --success: #10b981;
  --border: #e6eaf2;
  --shadow-md: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
  --radius-card: 12px;
}

[data-theme="dark"] {
  --bg: #0f1117;
  --surface: #1a1d27;
  --accent: #2b6eff;
  --border: #2d3148;
}`,
}));

// Mock GlassInput so we don't pull in form styles that may not be loaded
vi.mock('@/components/forms/GlassInput', () => ({
  GlassInput: (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input data-testid="glass-input" {...props} />
  ),
}));

// Mock SearchableSelect
vi.mock('@/components/forms/SearchableSelect', () => ({
  default: (props: { placeholder?: string; value?: string }) => (
    <div data-testid="searchable-select">{props.placeholder ?? props.value}</div>
  ),
}));

// Mock ColorSwatchPicker
vi.mock('@/components/forms/ColorSwatchPicker', () => ({
  ColorSwatchPicker: (props: { value?: string }) => (
    <div data-testid="color-swatch-picker">{props.value}</div>
  ),
}));

// Mock VoiceDropzone
vi.mock('@/components/forms/VoiceDropzone', () => ({
  VoiceDropzone: () => <div data-testid="voice-dropzone">VoiceDropzone</div>,
}));

// Mock VoicePills
vi.mock('@/pages/Voices/components/VoicePills', () => ({
  VoicePill: (props: { spec?: { label?: string } }) => (
    <span data-testid="voice-pill">{props.spec?.label}</span>
  ),
  VoicePillRow: (props: { pills?: Array<{ label: string }> }) => (
    <div data-testid="voice-pill-row">
      {props.pills?.map((p, i) => <span key={i}>{p.label}</span>)}
    </div>
  ),
  UntaggedBadge: () => <span data-testid="untagged-badge">missing attributes</span>,
}));

// Mock PredictiveProgressBar
vi.mock(
  '@/components/progress/PredictiveProgressBar/PredictiveProgressBar',
  () => ({
    PredictiveProgressBar: (props: { label?: string }) => (
      <div data-testid="progress-bar">{props.label ?? 'progress'}</div>
    ),
  }),
);

// Mock Switch (avoids CSS class dependency)
vi.mock('@/components/ui/Switch', () => ({
  Switch: (props: { label?: string; checked?: boolean }) => (
    <button type="button" role="switch" aria-checked={props.checked}>
      {props.label}
    </button>
  ),
}));

// Mock ActionMenu (avoids portal/framer-motion dependency)
vi.mock('@/components/ui/ActionMenu', () => ({
  ActionMenu: () => <button type="button" aria-label="More actions">⋯</button>,
}));

// Mock BrandLogo
vi.mock('@/components/layout/BrandLogo', () => ({
  BrandLogo: (props: { stacked?: boolean; showIcon?: boolean }) => (
    <div data-testid="brand-logo" data-stacked={props.stacked} data-show-icon={props.showIcon}>
      Audiobook Studio
    </div>
  ),
}));

// Mock StatusOrb
vi.mock('@/components/ui/StatusOrb', () => ({
  StatusOrb: () => <div data-testid="status-orb" />,
}));

// Dynamic import after mocks are registered
const { StyleguidePage } = await import('@/demo/styleguide/StyleguidePage');

// ---------------------------------------------------------------------------
// Test 1 — parseTokens: fixture string
// ---------------------------------------------------------------------------

const FIXTURE_CSS = `
:root {
  --bg: #f8fafc;
  --surface: #ffffff; /* main surface */
  --accent: #2b6eff;
  --shadow-md: 0 4px 6px rgba(0,0,0,0.1);
}

[data-theme="dark"] {
  --bg: #0f1117;
  --surface: #1a1d27;
  --dark-only: #ff0000;
}
`;

describe('parseTokens', () => {
  it('parses light tokens from :root block', () => {
    const entries = parseTokens(FIXTURE_CSS);
    const bg = entries.find(e => e.name === '--bg');
    expect(bg).toBeDefined();
    expect(bg!.lightValue).toBe('#f8fafc');
  });

  it('attaches dark values from [data-theme="dark"] to matching tokens', () => {
    const entries = parseTokens(FIXTURE_CSS);
    const surface = entries.find(e => e.name === '--surface');
    expect(surface).toBeDefined();
    expect(surface!.lightValue).toBe('#ffffff');
    expect(surface!.darkValue).toBe('#1a1d27');
  });

  it('captures inline comments', () => {
    const entries = parseTokens(FIXTURE_CSS);
    const surface = entries.find(e => e.name === '--surface');
    expect(surface!.comment).toBe('main surface');
  });

  it('includes dark-only tokens with empty lightValue', () => {
    const entries = parseTokens(FIXTURE_CSS);
    const darkOnly = entries.find(e => e.name === '--dark-only');
    expect(darkOnly).toBeDefined();
    expect(darkOnly!.lightValue).toBe('');
    expect(darkOnly!.darkValue).toBe('#ff0000');
  });
});

// ---------------------------------------------------------------------------
// Test 2 — StyleguidePage renders the 12 canonical section headings
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Test 3 — Typography section renders the type scale
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Test 5 — Proposals / chips are fully removed
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Test 6 — Theme side-by-side renders both data-theme wrappers
// ---------------------------------------------------------------------------

