import React from 'react';
import type { TtsEngine } from '@/types';

type ConfidenceState = 'success' | 'warning' | 'muted';

const confidenceStateForPercent = (value?: number | null): ConfidenceState => {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return 'muted';
  }
  if (value >= 70) return 'success';
  if (value >= 30) return 'warning';
  return 'muted';
};

const confidenceColorForState: Record<ConfidenceState, string> = {
  success: 'var(--success)',
  warning: 'var(--warning)',
  muted: 'var(--text-muted)',
};

const formatSpeed = (value?: number | null): string => {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return 'not calibrated';
  }
  return `${Number(value).toFixed(1)} c/s`;
};

export interface EngineCalibrationCardProps {
  engines: TtsEngine[];
}

export const EngineCalibrationCard: React.FC<EngineCalibrationCardProps> = ({ engines }) => {
  return (
    <section
      aria-label="Engine calibration"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '0.75rem',
        padding: '1rem',
        borderRadius: 'var(--radius-panel)',
        border: '1px solid var(--border)',
        background: 'var(--surface)',
        boxShadow: 'var(--shadow-sm)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span className="activity-page__stats-title" style={{ margin: 0 }}>
            Engine calibration
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        {engines.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 'var(--type-callout)', lineHeight: 1.5 }}>
            No engine calibration data yet.
          </div>
        ) : engines.map((engine) => {
          const confidenceState = confidenceStateForPercent(engine.calibration_confidence_percent);
          const speed = formatSpeed(engine.calibrated_cps);
          const confidenceLabel = typeof engine.calibration_confidence_percent === 'number'
            ? `${engine.calibration_confidence_percent}% confidence`
            : 'confidence unavailable';

          return (
            <div
              key={engine.engine_id}
              className="engine-calibration-row"
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) auto auto',
                alignItems: 'center',
                gap: '0.75rem',
                padding: '0.7rem 0.8rem',
                borderRadius: '12px',
                border: '1px solid var(--border)',
                background: 'var(--background)',
              }}
            >
              <div className="engine-calibration-row__name" style={{ minWidth: 0 }}>
                <div style={{ fontSize: 'var(--type-callout)', fontWeight: 800, color: 'var(--text-primary)' }}>
                  {engine.display_name}
                </div>
              </div>

              {/* Wrapping is set in activity.css: one line when the row is wide, wrapped inside the row when it is narrow (#606). */}
              <div className="engine-calibration-row__speed" style={{ fontSize: 'var(--type-callout)', fontWeight: 700, color: 'var(--text-secondary)' }}>
                {speed}
              </div>

                            <div className="engine-calibration-row__confidence" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', justifyContent: 'flex-end' }}>
                <span
                  data-testid={`engine-calibration-confidence-${engine.engine_id}`}
                  data-confidence-state={confidenceState}
                  aria-label={`${engine.display_name} confidence ${confidenceState}`}
                  title={confidenceLabel}
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: confidenceColorForState[confidenceState],
                    flexShrink: 0,
                  }}
                />
                <span className="engine-calibration-row__confidence-label" style={{ fontSize: 'var(--type-caption)', fontWeight: 700, color: 'var(--text-muted)' }}>
                  {engine.calibrated_cps == null ? 'confidence unavailable' : confidenceLabel}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
