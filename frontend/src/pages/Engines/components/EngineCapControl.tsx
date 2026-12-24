import React, { useEffect, useState } from 'react';
import type { TtsEngine, Settings } from '@/types';
import { api } from '@/api';
import { NumberStepper, CapHintText, CapRefusalMessage, CapWarningMessage } from '@/pages/Settings/components/SettingsComponents';
import { isParallelCapRefused } from '@/api/capRefusal';
import { capHint, capWarning, PARALLEL_CAP_COPY } from '@/utils/parallelCapCopy';
import type { CapLimitReason } from '@/hooks/useEngineConcurrency';

// Fallback ceiling when a plugin's manifest doesn't declare
// behavior.max_concurrent_workers; matches the MAX_GLOBAL_CONCURRENT_SYNTHESIS
// backstop (app/orchestration/scheduler/resources.py:44-46).
const DEFAULT_ENGINE_CAP_CEILING = 8;

interface EngineCapControlProps {
  engine: TtsEngine;
  settings?: Settings;
  /** The most this computer can comfortably run for this engine right now. */
  safeMax?: number;
  /** The most the server will accept for this engine right now; the stepper stops here. */
  hardMax?: number;
  /** What the server runs with for this engine; judged for the warning when there is no override. */
  effectiveCap?: number;
  /** The cap asked for (override or global); compared with effectiveCap for the limit line. */
  requestedCap?: number;
  /** Why the engine runs below requestedCap, if it does. */
  limitedBy?: CapLimitReason;
  memoryMeasurable: boolean;
  onUpdate: () => void | Promise<void>;
  onLimitsRefresh?: () => void;
  onShowNotification?: (message: string) => void;
  /** In a developer scenario nothing is saved; the card logs what would have happened. */
  onSimulated?: (message: string) => void;
}

/**
 * The engine's "Concurrent renders" control, moved out of EngineCard so the
 * card stays a readable size. Saves through the single-key PUT.
 */
export const EngineCapControl: React.FC<EngineCapControlProps> = ({
  engine, settings, safeMax, hardMax, effectiveCap, requestedCap, limitedBy, memoryMeasurable,
  onUpdate, onLimitsRefresh, onShowNotification, onSimulated,
}) => {
  const [savingCap, setSavingCap] = useState(false);
  const [capRefusal, setCapRefusal] = useState<string | null>(null);
  const engineCapCeiling: number =
    typeof engine.behavior?.max_concurrent_workers === 'number'
      ? engine.behavior.max_concurrent_workers
      : DEFAULT_ENGINE_CAP_CEILING;
  const effectiveCapLimit = hardMax != null ? Math.min(engineCapCeiling, hardMax) : engineCapCeiling;
  const capHintText = capHint({ safeMax, hardMax, ceiling: engineCapCeiling, memoryMeasurable });
  const currentEngineCap = settings?.tts_engine_caps?.[engine.engine_id];
  const [engineCapInput, setEngineCapInput] = useState<string>(
    currentEngineCap != null ? String(currentEngineCap) : ''
  );
  const warnedCap = engineCapInput === '' ? effectiveCap ?? 0 : Number(engineCapInput) || 0;
  const capWarningText = capWarning({ value: warnedCap, safeMax, memoryMeasurable });
  // The setting this engine inherits; the limit line below explains a lower running number.
  const inheritedCap = limitedBy ? requestedCap ?? effectiveCap : effectiveCap;
  const inheritText = engineCapInput === '' && inheritedCap != null ? PARALLEL_CAP_COPY.inheritsGlobal(inheritedCap) : null;
  const limitText =
    limitedBy && effectiveCap != null && requestedCap != null && effectiveCap < requestedCap
      ? limitedBy === 'memory'
        ? PARALLEL_CAP_COPY.runningBelowSaved(requestedCap, effectiveCap)
        : PARALLEL_CAP_COPY.engineCeiling(effectiveCap)
      : null;
  const capDescribedBy =
    [
      inheritText ? `engine-cap-inherit-${engine.engine_id}` : null,
      limitText ? `engine-cap-limit-${engine.engine_id}` : null,
      capHintText ? `engine-cap-hint-${engine.engine_id}` : null,
      capWarningText ? `engine-cap-warning-${engine.engine_id}` : null,
      capRefusal ? `engine-cap-error-${engine.engine_id}` : null,
    ]
      .filter(Boolean)
      .join(' ') || undefined;

  useEffect(() => {
    setEngineCapInput(currentEngineCap != null ? String(currentEngineCap) : '');
  }, [currentEngineCap, engine.engine_id]);

  // Saves through the single-key PUT, which merges one engine's override
  // server-side (a whole-map POST from a stale copy could clobber another
  // engine's override). Typed values above the hard limit still go to the
  // server so the refusal can explain itself.
  const handleSaveEngineCap = async (rawValue: string) => {
    if (onSimulated) {
      onSimulated(`Simulated: Concurrency cap saved for ${engine.display_name}.`);
      return;
    }
    const blank = rawValue.trim() === '';
    const parsed = parseInt(rawValue, 10);
    if (blank ? currentEngineCap == null : Number.isNaN(parsed) || parsed < 1) return;
    // Blank with a saved override clears it back to the Settings value.
    const next = blank ? null : Math.min(parsed, engineCapCeiling);
    setEngineCapInput(next == null ? '' : String(next));
    setSavingCap(true);
    setCapRefusal(null);
    try {
      await api.saveEngineCap(engine.engine_id, next);
      await onUpdate();
      onLimitsRefresh?.();
      onShowNotification?.(`${engine.display_name} concurrency cap saved.`);
    } catch (err) {
      if (isParallelCapRefused(err)) {
        // Nothing was saved: snap the field back and keep the reason on screen.
        console.info('Cap save refused', err.refusal.correlation_id);
        setCapRefusal(err.refusal.message);
        setEngineCapInput(currentEngineCap != null ? String(currentEngineCap) : '');
        onLimitsRefresh?.();
      } else {
        console.error('Failed to save engine concurrency cap', err);
        setEngineCapInput(currentEngineCap != null ? String(currentEngineCap) : '');
        onShowNotification?.(PARALLEL_CAP_COPY.genericSaveError);
      }
    } finally {
      setSavingCap(false);
    }
  };

  return (
    <div className="engine-cap">
      <div>
        <label htmlFor={`engine-cap-${engine.engine_id}`} className="engine-cap__label">
          Concurrent renders
        </label>
        <p className="engine-cap__description">
          {PARALLEL_CAP_COPY.engineCardDescription(effectiveCapLimit)}
        </p>
        {inheritText && <CapHintText id={`engine-cap-inherit-${engine.engine_id}`}>{inheritText}</CapHintText>}
        {limitText && <CapHintText id={`engine-cap-limit-${engine.engine_id}`}>{limitText}</CapHintText>}
        {capHintText && <CapHintText id={`engine-cap-hint-${engine.engine_id}`}>{capHintText}</CapHintText>}
        {capWarningText && <CapWarningMessage id={`engine-cap-warning-${engine.engine_id}`}>{capWarningText}</CapWarningMessage>}
        {capRefusal && <CapRefusalMessage id={`engine-cap-error-${engine.engine_id}`}>{capRefusal}</CapRefusalMessage>}
      </div>
      <NumberStepper
        id={`engine-cap-${engine.engine_id}`}
        ariaLabel={`${engine.display_name} concurrent render cap`}
        value={engineCapInput === '' ? effectiveCap ?? 1 : Number(engineCapInput) || 1}
        displayValue={engineCapInput}
        min={1}
        max={effectiveCapLimit}
        describedBy={capDescribedBy}
        disabled={savingCap}
        onStep={(next) => {
          setEngineCapInput(String(next));
          handleSaveEngineCap(String(next));
        }}
        onInputChange={(raw) => {
          setCapRefusal(null);
          setEngineCapInput(raw);
        }}
        onInputBlur={(raw) => handleSaveEngineCap(raw)}
      />
    </div>
  );
};
