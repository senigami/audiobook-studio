/**
 * WelcomePage — first-entry welcome / getting-started splash.
 *
 * Rendered at route "/" inside the app shell (rail + top bar provided by the
 * shell). This component renders only the centered splash content column.
 */
import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Mic,
  Volume2,
  FileText,
  Puzzle,
  ChevronRight,
  TriangleAlert,
} from 'lucide-react';

import type { TtsEngine } from '@/types';
import { FirstStartSpinner } from '@/components/FirstStartNote';
import { downloadSizeText, firstStartEngine } from '@/utils/firstStart';
import { isDelegationOnly } from '@/pages/Engines/components/engineStatus';

import '@/pages/Welcome/WelcomePage.css';

// ---------------------------------------------------------------------------
// Status chip — semantically tinted inline badge

type ChipVariant = 'success' | 'accent' | 'neutral' | 'warning';

const chipStyles: Record<ChipVariant, React.CSSProperties> = {
  success: {
    background: 'var(--success-tint-bg)',
    border: '1px solid var(--success-color)',
    color: 'var(--success-on-tint)',
  },
  warning: {
    background: 'var(--warning-tint-bg)',
    border: '1px solid var(--warning-tint-border)',
    color: 'var(--warning-text)',
  },
  accent: {
    background: 'var(--accent-tint-bg)',
    border: '1px solid var(--accent-tint-border)',
    color: 'var(--action-primary)',
  },
  neutral: {
    background: 'var(--surface-alt)',
    border: '1px solid var(--border)',
    color: 'var(--text-secondary)',
  },
};

const StatusChip: React.FC<{ variant: ChipVariant; children: React.ReactNode }> = ({
  variant,
  children,
}) => (
  <span className="welcome-status-chip" style={chipStyles[variant]}>
    {children}
  </span>
);

// ---------------------------------------------------------------------------
// StepCard — numbered getting-started item

const StepCard: React.FC<{
  number: number;
  icon: React.ReactNode;
  heading: string;
  body: string;
}> = ({ number, icon, heading, body }) => (
  <div className="welcome-step-card">
    <div className="welcome-step-card__header">
      <div className="welcome-step-card__number-badge">
        <span className="welcome-step-card__number-badge-text">{number}</span>
      </div>
      <span className="text-accent" style={{ display: 'flex', alignItems: 'center' }}>
        {icon}
      </span>
      <span className="welcome-step-card__heading">{heading}</span>
    </div>
    <p className="welcome-step-card__body">{body}</p>
  </div>
);

// ---------------------------------------------------------------------------
// DocCard — muted link-style card
// ---------------------------------------------------------------------------

const DocCard: React.FC<{ icon: React.ReactNode; label: string; to: string }> = ({ icon, label, to }) => (
  <Link to={to} aria-label={label} className="welcome-doc-card">
    <span className="welcome-doc-card__icon">{icon}</span>
    <span className="welcome-doc-card__label">{label}</span>
    <ChevronRight size={14} strokeWidth={1.8} className="welcome-doc-card__chevron" />
  </Link>
);

// ---------------------------------------------------------------------------
// Section label

const SectionLabel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="label-micro-muted-strong welcome-section-label">{children}</div>
);

// ---------------------------------------------------------------------------
// WelcomePage

export const WelcomePage: React.FC<{ engines?: TtsEngine[] }> = ({ engines }) => {
  const navigate = useNavigate();
  // An empty list means the engine server has not answered yet: claim nothing.
  const known = Boolean(engines?.length);
  // With another engine already on, voices can speak, so Studio is ready.
  const starting = engines?.some((e) => e.enabled && !isDelegationOnly(e)) ? null : firstStartEngine(engines);
  const failed = starting?.first_start?.state === 'failed';
  const size = starting ? downloadSizeText(starting) : null;

  return (
    <div className="welcome-page">
      <div className="welcome-page__container">
        {/* ── Brand hero ── */}
        <div className="welcome-hero">
          <img src="/logo.png" alt="Audiobook Studio" className="welcome-hero__logo" />

          <div className="welcome-hero__intro">
            <h1 className="welcome-hero__title">
              Audiobook{' '}
              <span className="text-accent">Studio</span>
            </h1>
            <p className="welcome-hero__subtitle">
              Studio runs on your computer. Add a voice, import a manuscript and
              start rendering. The three steps below get you there.
            </p>
          </div>

          {/* Status chips */}
          <div className="welcome-hero__chips">
            {known && !starting && <StatusChip variant="success">Ready to go</StatusChip>}
            {starting && !failed && (
              <StatusChip variant="neutral"><FirstStartSpinner size={12} /> Getting voices ready</StatusChip>
            )}
            {failed && (
              <StatusChip variant="warning"><TriangleAlert size={12} aria-hidden="true" /> Voices need attention</StatusChip>
            )}
            <StatusChip variant="accent">Your engines, your rules</StatusChip>
            <StatusChip variant="neutral">Cloud voices are optional</StatusChip>
          </div>

          {starting && (
            <div className="welcome-first-start">
              <p role="status">
                {failed
                  ? `${starting.display_name} couldn't get ready. Voices can't speak yet.`
                  : `${starting.display_name} is getting ready.${size ? ` The first time, it downloads a voice model of ${size}.` : ''} You can add books and text now.`}
              </p>
              {failed && <Link to="/engines" className="first-start-link">Open Engines</Link>}
            </div>
          )}
        </div>

        {/* ── CTAs ── */}
        <div className="welcome-ctas">
          <button onClick={() => navigate('/library')} className="welcome-cta-primary">
            Enter Library
            <span className="welcome-cta-primary__arrow">→</span>
          </button>
          <Link to="/help" className="welcome-cta-secondary">
            View Documentation
          </Link>
        </div>

        {/* ── Getting started ── */}
        <div className="welcome-section">
          <SectionLabel>Getting started</SectionLabel>
          <div className="welcome-steps">
            <StepCard
              number={1}
              icon={<Mic size={16} strokeWidth={2} />}
              heading="Add or choose a voice"
              body="Browse the voice library or clone a new speaker from a short audio sample. Voices are portable and work across any book."
            />
            <StepCard
              number={2}
              icon={<BookOpen size={16} strokeWidth={2} />}
              heading="Create a book and import your manuscript"
              body="Start a new project, then paste or upload chapter text. The manuscript editor keeps your source and generated audio in sync."
            />
            <StepCard
              number={3}
              icon={<Volume2 size={16} strokeWidth={2} />}
              heading="Cast characters and render to audio"
              body="Assign voices to characters in the Casting pane, then send chapters to the render queue. Studio shows live progress, segment by segment."
            />
          </div>
        </div>

        {/* ── Learn more / Docs ── */}
        <div className="welcome-section">
          <SectionLabel>Learn more</SectionLabel>
          <div className="welcome-docs">
            <DocCard
              icon={<FileText size={14} strokeWidth={1.8} />}
              label="Getting Started Guide"
              to="/help/getting-started/quick-tour"
            />
            <DocCard
              icon={<Mic size={14} strokeWidth={1.8} />}
              label="How voice cloning works"
              to="/help/concepts/voices"
            />
            <DocCard
              icon={<Puzzle size={14} strokeWidth={1.8} />}
              label="Plugins and engines"
              to="/help/plugin-sdk/overview"
            />
            <DocCard
              icon={<BookOpen size={14} strokeWidth={1.8} />}
              label="Read the docs"
              to="/help"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
