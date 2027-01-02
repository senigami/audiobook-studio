import React, { useState, useEffect, useId } from 'react';
import { displayUrl } from '@/utils/safeUrl';
import { ChevronRight, Play, ShieldCheck, Download, Trash2, Loader2 } from 'lucide-react';
import type { TtsEngine, Settings } from '@/types';
import { api } from '@/api';
import { ConfirmModal } from '@/components/overlays/ConfirmModal';
import { PluginTrustModal, type PluginPreviewInfo } from '@/components/overlays/PluginTrustModal';
import { ToggleButton } from '@/pages/Settings/components/SettingsComponents';
import type { CapLimitReason } from '@/hooks/useEngineConcurrency';
import { StatusCapsule } from '@/components/ui/StatusCapsule';
import { engineStatusCapsule, isDelegationOnly } from '@/pages/Engines/components/engineStatus';
import { EngineCapControl } from '@/pages/Engines/components/EngineCapControl';
import { EngineDevPanel } from '@/pages/Engines/components/EngineDevPanel';
import { mergeScenarioEngine } from '@/pages/Engines/components/engineScenarioMerge';
import { EngineCalibrationChip, EngineCalibrationSection } from '@/pages/Engines/components/EngineCalibrationSection';
import { EngineSettingsForm } from '@/pages/Engines/components/EngineSettingsForm';
import { EngineTestSample } from '@/pages/Engines/components/EngineTestSample';
import { EngineLogoTile } from '@/pages/Engines/components/EngineLogoTile';
import { EngineSetupNotices } from '@/pages/Engines/components/EngineSetupNotices';
import { EngineUsageLine } from '@/pages/Engines/components/EngineUsageLine';
import { useEngineUsage } from '@/pages/Engines/components/useEngineUsage';
import { MODEL_LOADING_NOTE, verificationReason } from '@/utils/engineVerification';
import '@/pages/Engines/components/EngineCard.css';

const getErrorMessage = (err: any): string => {
  if (typeof err === 'string') return err;
  return err.message || err.error || 'Unknown error';
};

export const EngineCard: React.FC<{
  engine: TtsEngine;
  onUpdate: () => void;
  onShowNotification?: (message: string) => void;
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
  memoryMeasurable?: boolean;
  onLimitsRefresh?: () => void;
  /** Official plugin website from the registry; only shown in this expanded detail. */
  websiteUrl?: string | null;
  /** Logo Studio ships for this engine's registry entry; used when the plugin has none of its own. */
  registryLogoUrl?: string | null;
}> = ({ engine, onUpdate, onShowNotification, settings, safeMax, hardMax, effectiveCap, requestedCap, limitedBy, memoryMeasurable = true, onLimitsRefresh, websiteUrl, registryLogoUrl }) => {
  const usage = useEngineUsage(engine);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyElapsedSec, setVerifyElapsedSec] = useState(0);
  // The outcome of the last verification run from this card, shown on the card
  // itself so a save that triggers one is never silent (#568).
  const [verifyOutcome, setVerifyOutcome] = useState<{ ok: boolean; message: string } | null>(null);
  // True while a verification waits on a model load (#586).
  const [modelLoading, setModelLoading] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [testResult, setTestResult] = useState(engine.last_test);
  const [removing, setRemoving] = useState(false);
  const [removeConfirmOpen, setRemoveConfirmOpen] = useState(false);
  const [deleteData, setDeleteData] = useState(true);
  const [dataSizeBytes, setDataSizeBytes] = useState<number | null>(null);

  useEffect(() => {
    if (!removeConfirmOpen) return;
    setDeleteData(true);
    setDataSizeBytes(null);
    let cancelled = false;
    api
      .fetchEngineDataSize(engine.engine_id)
      .then((res) => {
        if (
          !cancelled &&
          typeof res?.bytes === 'number' &&
          Number.isFinite(res.bytes) &&
          res.bytes >= 0
        ) {
          setDataSizeBytes(res.bytes);
        }
      })
      .catch(() => {
        // Leave dataSizeBytes null so the checkbox row still renders without capsule.
      });
    return () => {
      cancelled = true;
    };
  }, [removeConfirmOpen, engine.engine_id]);
  const [depsModal, setDepsModal] = useState<{ open: boolean; preview: PluginPreviewInfo | null }>({
    open: false,
    preview: null,
  });
  const [activeScenario, setActiveScenario] = useState<any | null>(null);
  const [devLogs, setDevLogs] = useState<string[]>([]);
  const addDevLog = (msg: string) => {
    setDevLogs(prev => [`[${new Date().toLocaleTimeString()}] ${msg}`, ...prev].slice(0, 50));
  };

  React.useEffect(() => {
    setTestResult(engine.last_test);
    // Clear scenario and logs if engine ID changes
    setActiveScenario(null);
    setDevLogs([]);
  }, [engine.last_test, engine.engine_id]);

  useEffect(() => {
    if (!verifying) {
      setVerifyElapsedSec(0);
      return;
    }
    const startedAt = performance.now();
    const tick = () => setVerifyElapsedSec(Math.floor((performance.now() - startedAt) / 1000));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [verifying]);

  const displayEngine = activeScenario
    ? mergeScenarioEngine(engine, activeScenario.engine_detail)
    : engine;

  // A result from this card is shown only while the engine data agrees with
  // it: a later verification from elsewhere (the page notice) or a lost
  // verification after a reload replaces it.
  const shownOutcome = verifyOutcome && verifyOutcome.ok === Boolean(displayEngine.verified) ? verifyOutcome : null;
  // One sentence-case capsule says how ready the engine is (M5).
  const statusCapsule = engineStatusCapsule(displayEngine);
  // Studio is checking it itself: a switch or a Verify now would only queue behind that check.
  const gettingReady = displayEngine.first_start?.state === 'checking';
  const [open, setOpen] = useState(false);
  const rowId = useId();
  const bodyId = `${rowId}-body`;
  const subId = `${rowId}-sub`;
  // "Runs on this computer · 1.0.1": where it runs, then its version. A
  // delegation-only engine (Mixed) says what it does instead.
  const subtitle = [
    isDelegationOnly(displayEngine)
      ? 'Uses a different engine per character'
      : displayEngine.cloud ? 'Cloud voices' : 'Runs on this computer',
    displayEngine.version ? displayEngine.version : null,
  ].filter(Boolean).join(' · ');
  const canEnable = displayEngine.can_enable ?? (displayEngine.status === 'ready' || displayEngine.enabled);
  const missingDependencies = Array.isArray(displayEngine.missing_dependencies)
    ? displayEngine.missing_dependencies.filter((dep): dep is string => Boolean(dep && String(dep).trim()))
    : [];
  const needsDependencyInstall = displayEngine.dependencies_satisfied === false;
  const dependencyMessage = needsDependencyInstall && missingDependencies.length > 0
    ? `Missing dependencies: ${missingDependencies.join(', ')}.`
    : '';
  const setupMessage = displayEngine.setup_message || displayEngine.health_message || '';
  const enablementMessage = displayEngine.enablement_message || setupMessage || dependencyMessage || (!displayEngine.enabled && !canEnable ? 'Resolve engine setup before enabling this plugin.' : '');

  const handleResetCalibration = async () => {
    if (activeScenario) {
      addDevLog(`Simulated: Reset calibration requested for ${displayEngine.display_name}.`);
      return;
    }
    setSaving(true);
    try {
      await api.resetEngineCalibration(displayEngine.engine_id);
      onShowNotification?.(`${displayEngine.display_name} calibration history reset.`);
      await onUpdate();
    } catch (err: any) {
      const msg = getErrorMessage(err);
      if (engine.dev?.enabled) addDevLog(`Error: ${msg}`);
      onShowNotification?.(`Reset calibration failed: ${msg}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSettings = async (settings: Record<string, any>) => {
    if (activeScenario) {
      addDevLog(`Simulated: Settings saved for ${displayEngine.display_name}.`);
      return;
    }
    setSaving(true);
    setSaveError(null);
    let verificationCleared = false;
    try {
      const res = await api.updateEngineSettings(engine.engine_id, settings);
      verificationCleared = res?.verification_cleared === true;
      await onUpdate();
      onShowNotification?.(
        verificationCleared
          ? `${engine.display_name} settings saved. Verifying with the new settings…`
          : `${engine.display_name} settings saved.`,
      );
    } catch (err) {
      console.error('Failed to save settings', err);
      const msg = getErrorMessage(err);
      if (engine.dev?.enabled) addDevLog(`Error: ${msg}`);
      setSaveError(`Not saved. ${msg}`);
    } finally {
      setSaving(false);
    }
    // The server cleared verification because a setting it depends on
    // changed: verify again now instead of leaving the engine unverified.
    if (verificationCleared) await runVerification();
  };

  const runVerification = async () => {
    setVerifying(true);
    setVerifyOutcome(null);
    // The page does not poll, so the model may have loaded or unloaded since
    // this engine was fetched: start from it, then ask the server.
    setModelLoading(displayEngine.model_warm === false);
    api.fetchEngines()
      .then((list) => {
        const fresh = list?.find((e) => e?.engine_id === engine.engine_id);
        if (fresh) setModelLoading(fresh.model_warm === false);
      })
      .catch(() => {});
    let outcome: { ok: boolean; message: string };
    try {
      const res = await api.verifyEngine(engine.engine_id);
      if (res?.ok) {
        outcome = { ok: true, message: `${engine.display_name} is verified.` };
        onShowNotification?.(`${engine.display_name} verified successfully.`);
      } else {
        const msg = res?.error || res?.message || 'Unknown error';
        if (engine.dev?.enabled) addDevLog(`Error: Verification failed: ${msg}`);
        outcome = { ok: false, message: `Verification failed: ${msg}` };
        onShowNotification?.(`Verification failed: ${msg}`);
      }
    } catch (err) {
      const msg = getErrorMessage(err);
      if (engine.dev?.enabled) addDevLog(`Error: ${msg}`);
      outcome = { ok: false, message: `Verification failed for ${engine.display_name}.` };
      onShowNotification?.(`Verification failed for ${engine.display_name}.`);
    }
    // Refresh first, so the card never shows a result its engine data contradicts.
    await onUpdate();
    setVerifyOutcome(outcome);
    setVerifying(false);
  };

  const handleResetSetting = async (settingKey: string) => {
    if (activeScenario) {
      addDevLog(`Simulated: Reset setting '${settingKey}' for ${displayEngine.display_name}.`);
      return;
    }
    setSaving(true);
    try {
      await api.clearEngineSetting(engine.engine_id, settingKey);
      await onUpdate();
      const label = settingKey === 'computer_speed_multiplier'
        ? 'baseline'
        : settingKey.replace(/_/g, ' ');
      onShowNotification?.(`${engine.display_name} ${label} reset.`);
    } catch (err) {
      console.error('Failed to reset engine setting', err);
      const msg = getErrorMessage(err);
      if (engine.dev?.enabled) addDevLog(`Error: ${msg}`);
      onShowNotification?.('Failed to reset engine setting.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`engine-row${open ? ' engine-row--open' : ''}`} data-testid={`engine-row-${engine.engine_id}`}>
      {/* A System Settings row (M5): icon, name and subtitle, status capsule,
          switch, disclosure chevron. The name is the disclosure button (the
          accordion pattern), so the switch is never nested inside it; a click
          anywhere else on the row that is not a control also toggles it. */}
      <div
        className="engine-row__summary"
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('button, a, input, select, textarea, label')) return;
          setOpen((value) => !value);
        }}
      >
        <EngineLogoTile
          logos={[engine.logo_url, registryLogoUrl]}
          name={displayEngine.display_name || displayEngine.engine_id}
        />
        <span className="inset-nav-row__text">
          <span className="engine-row__title-line">
            <h3 className="inset-nav-row__title engine-row__title">
              <button
                type="button"
                className="engine-row__toggle"
                aria-expanded={open}
                aria-controls={bodyId}
                aria-describedby={subId}
                onClick={() => setOpen((value) => !value)}
              >
                {displayEngine.display_name}
              </button>
            </h3>
            {displayEngine.dev?.enabled && <span className="engine-card__dev-badge">Dev</span>}
          </span>
          <span className="inset-nav-row__sub" id={subId}>{subtitle}</span>
          <EngineUsageLine model={usage} engineName={displayEngine.display_name} />
          {/* Calibration chip row, visible in the collapsed row */}
          <EngineCalibrationChip
            engine={displayEngine}
            saving={saving}
            onResetCalibration={handleResetCalibration}
          />
        </span>
        <span className="inset-nav-row__trail engine-row__trail">
          <StatusCapsule tone={statusCapsule.tone} testId={`engine-status-${engine.engine_id}`}>{statusCapsule.label}</StatusCapsule>
          <ToggleButton
            ariaLabel={`${displayEngine.display_name} on`}
            enabled={displayEngine.enabled}
            busy={saving || gettingReady}
            disabled={saving || (!displayEngine.enabled && !canEnable)}
            title={displayEngine.enabled ? 'Turn off' : enablementMessage || (displayEngine.verified ? 'Turn on' : 'Verify this engine before turning it on.')}
            onClick={async (e: React.MouseEvent) => {
              e.preventDefault();
              e.stopPropagation();
              if (!displayEngine.enabled && !canEnable) return;
              if (activeScenario) {
                addDevLog(`Simulated: ${displayEngine.display_name} ${!displayEngine.enabled ? 'enabled' : 'disabled'}.`);
                return;
              }
              setSaving(true);
              try {
                await api.updateEngineSettings(displayEngine.engine_id, { enabled: !displayEngine.enabled });
                await onUpdate();
                onShowNotification?.(`${displayEngine.display_name} ${!displayEngine.enabled ? 'enabled' : 'disabled'}.`);
              } catch (err) {
                const msg = getErrorMessage(err);
                if (engine.dev?.enabled) addDevLog(`Error: ${msg}`);
                onShowNotification?.(`Failed to ${!displayEngine.enabled ? 'enable' : 'disable'} ${displayEngine.display_name}.`);
              } finally {
                setSaving(false);
              }
            }}
          />
          <ChevronRight size={16} aria-hidden="true" className="inset-nav-row__chevron details-chevron" />
        </span>
      </div>
      <div className="engine-card__body" id={bodyId} hidden={!open}>
        <EngineCalibrationSection
          engine={displayEngine}
          saving={saving}
          onResetCalibration={handleResetCalibration}
        />

        <p style={{ margin: '0 0 1.25rem 0', fontSize: 'var(--type-callout)' }}>
          {displayEngine.author ? `Engine by ${displayEngine.author}. ` : ''}
          {displayEngine.homepage && (
            <a href={displayEngine.homepage} target="_blank" rel="noreferrer" style={{ color: 'var(--action-primary)', textDecoration: 'none' }}>
              View Documentation
            </a>
          )}
        </p>

        {websiteUrl && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', margin: '0 0 1.25rem 0', fontSize: 'var(--type-callout)' }}>
            <span style={{ color: 'var(--text-muted)' }}>Website</span>
            <a
              href={websiteUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Website, ${displayUrl(websiteUrl)} (opens in a new tab)`}
              style={{ color: 'var(--action-primary)', textDecoration: 'none', overflowWrap: 'anywhere' }}
            >
              {displayUrl(websiteUrl)} {'\u2197'}
            </a>
          </div>
        )}

        <EngineSetupNotices
          engine={displayEngine}
          setupMessage={setupMessage}
          dependencyMessage={dependencyMessage}
          needsDependencyInstall={needsDependencyInstall}
        />

        {(verifying || shownOutcome || displayEngine.status === 'unverified') && (
          <div
            role="status"
            data-testid="engine-verify-state"
            className="engine-setup-notice"
            style={shownOutcome?.ok && !verifying ? { borderColor: 'var(--border)', background: 'var(--surface-dim)', color: 'var(--text-secondary)' } : undefined}
          >
            {verifying
              ? <Loader2 size={16} className="animate-spin" style={{ marginTop: '0.1rem', flexShrink: 0 }} />
              : <ShieldCheck size={16} style={{ marginTop: '0.1rem', flexShrink: 0 }} />}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              {verifying ? (
                <strong className="engine-setup-notice__title">Verifying… {verifyElapsedSec}s</strong>
              ) : shownOutcome ? (
                <strong className="engine-setup-notice__title" style={{ color: shownOutcome.ok ? 'var(--text-primary)' : 'var(--error-text-strong)' }}>
                  {shownOutcome.message}
                </strong>
              ) : (
                <strong className="engine-setup-notice__title">Needs verification</strong>
              )}
              {verifying && modelLoading && (
                <span>{MODEL_LOADING_NOTE}</span>
              )}
              {!verifying && displayEngine.status === 'unverified' && (
                <span>
                  {verificationReason(displayEngine) || 'Verify this engine before it can be used.'}
                </span>
              )}
            </div>
          </div>
        )}

        {displayEngine.first_start?.state === 'failed' && displayEngine.first_start.error && (
          <p className="inset-footnote">First check: {displayEngine.first_start.error}</p>
        )}

        <EngineUsageLine model={usage} engineName={displayEngine.display_name} detail />

        <EngineSettingsForm
          engine={displayEngine}
          // Busy while verifying too: a second save during a verification
          // could be marked verified by the run that tested the old settings.
          saving={saving || verifying}
          onSave={handleSaveSettings}
          saveError={saveError}
          onReset={handleResetSetting}
        />

        <EngineTestSample engine={displayEngine} testResult={testResult} />

        {/* Delegation-only orchestrators (declared via behavior.features) dispatch
            each segment to a real sub-engine rather than rendering themselves, so
            a per-engine concurrency cap has no meaning for them. Gated on the
            dedicated `delegation_only` flag, not `segment_orchestration` — that
            flag means "this engine's chapters use Studio's chunk-group fan-out
            with resumable recovery" (see app/engines/behavior.py), which XTTS
            also declares despite being a real synthesizer with genuine
            per-engine concurrency worth capping. */}
        {!isDelegationOnly(displayEngine) && (
          <EngineCapControl
            engine={engine}
            settings={settings}
            safeMax={safeMax}
            hardMax={hardMax}
            effectiveCap={effectiveCap}
            requestedCap={requestedCap}
            limitedBy={limitedBy}
            memoryMeasurable={memoryMeasurable}
            onUpdate={onUpdate}
            onLimitsRefresh={onLimitsRefresh}
            onShowNotification={onShowNotification}
            onSimulated={activeScenario ? addDevLog : undefined}
          />
        )}

        <div className="engine-card__footer">
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-glass engine-icon-btn"
              title="Run a real sample render using the Studio default voice reference."
              disabled={saving || testing || displayEngine.status !== 'ready'}
              onClick={async () => {
                if (activeScenario) {
                  addDevLog(activeScenario.dev_logs?.test || `Simulated: Synthesis requested for ${displayEngine.display_name}.`);
                  return;
                }
                setTesting(true);
                try {
                  const res = await api.testEngine(displayEngine.engine_id);
                  setTestResult(res);
                  onShowNotification?.(`Test sample generated for ${displayEngine.display_name}.`);
                } catch (err: any) {
                  const msg = getErrorMessage(err);
                  if (engine.dev?.enabled) addDevLog(`Error: ${msg}`);
                  onShowNotification?.(`Test failed: ${msg}`);
                } finally {
                  setTesting(false);
                }
              }}
              style={{ opacity: displayEngine.status !== 'ready' ? 0.5 : 1 }}
            >
              {testing ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
              {testing ? 'Running...' : 'Run Test'}
            </button>
            <button
              type="button"
              className="btn-glass engine-icon-btn"
              title={verifying
                ? `Verifying… ${verifyElapsedSec}s elapsed. A cold engine may take up to a minute to load its model.`
                : 'Verify this engine using the Studio default voice reference sample. A cold engine may take up to a minute to load its model.'}
              disabled={saving || verifying || gettingReady || displayEngine.verified}
              onClick={async () => {
                if (activeScenario) {
                  addDevLog(activeScenario.dev_logs?.verify || `Simulated: Verification requested for ${displayEngine.display_name}.`);
                  return;
                }
                await runVerification();
              }}
              style={{ opacity: (displayEngine.verified || verifying) ? 0.7 : 1 }}
            >
              {verifying ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />} {verifying ? `Verifying… ${verifyElapsedSec}s` : (displayEngine.verified ? 'Verified' : 'Verify')}
            </button>
            {needsDependencyInstall && (
              <button
                type="button"
                className="btn-glass engine-icon-btn"
                title="Install the Python packages required by this engine."
                disabled={saving || installing}
                onClick={async () => {
                  if (activeScenario) {
                    addDevLog(activeScenario.dev_logs?.install || `Simulated: Installing dependencies for ${displayEngine.display_name}.`);
                    return;
                  }
                  // Fetch requirements and show trust modal before installing.
                  setInstalling(true);
                  try {
                    const reqRes = await api.fetchEngineRequirements(displayEngine.engine_id);
                    const requirements: string[] = Array.isArray(reqRes.requirements) ? reqRes.requirements : [];
                    setDepsModal({
                      open: true,
                      preview: {
                        engine_id: displayEngine.engine_id,
                        display_name: displayEngine.display_name,
                        version: displayEngine.version ?? null,
                        requirements,
                      },
                    });
                  } catch (err: any) {
                    const msg = getErrorMessage(err);
                    if (engine.dev?.enabled) addDevLog(`Error fetching requirements: ${msg}`);
                    // Fallback: proceed without requirements list if fetch failed.
                    setDepsModal({
                      open: true,
                      preview: {
                        engine_id: displayEngine.engine_id,
                        display_name: displayEngine.display_name,
                        version: displayEngine.version ?? null,
                        requirements: [],
                      },
                    });
                  } finally {
                    setInstalling(false);
                  }
                }}
                style={{
                  color: 'var(--warning-text)',
                  background: 'var(--warning-tint-bg)',
                  border: '1px solid var(--warning-tint-border)',
                  opacity: (saving || installing) ? 0.5 : 1
                }}
              >
                {installing ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                {installing ? 'Installing...' : 'Install Deps'}
              </button>
            )}
          </div>

            {!displayEngine.built_in && (
              <button
                type="button"
                className="btn-glass engine-icon-btn"
                disabled={removing || saving || installing}
                title="Uninstall this plugin"
                onClick={() => setRemoveConfirmOpen(true)}
                style={{
                  color: 'var(--error-text-strong)',
                  opacity: removing ? 0.5 : 1
                }}
              >
                {removing ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                {removing ? 'Uninstalling...' : 'Uninstall'}
              </button>
            )}
        </div>
        <ConfirmModal
          isOpen={removeConfirmOpen}
          onCancel={() => setRemoveConfirmOpen(false)}
          onConfirm={async () => {
            setRemoveConfirmOpen(false);
            if (activeScenario) {
              addDevLog(`Simulated: Uninstall requested for ${displayEngine.display_name}.`);
              return;
            }
            try {
              setRemoving(true);
              const shouldDeleteData = dataSizeBytes === 0 ? false : deleteData;
              const res = await api.removeEnginePlugin(displayEngine.engine_id, {
                deleteData: shouldDeleteData,
              });
              if (res.ok) {
                const hasDataErrors =
                  (typeof res.data_error_count === 'number' && res.data_error_count > 0) ||
                  (Array.isArray(res.data_errors) && res.data_errors.length > 0);
                onShowNotification?.(
                  hasDataErrors
                    ? 'Uninstalled, but some downloaded files could not be deleted.'
                    : 'Plugin uninstalled successfully.',
                );
                await onUpdate();
              } else {
                onShowNotification?.(res.message || 'Uninstall failed.');
              }
            } catch (err) {
              const msg = getErrorMessage(err);
              if (engine.dev?.enabled) addDevLog(`Error: ${msg}`);
              onShowNotification?.('Failed to uninstall plugin.');
            } finally {
              setRemoving(false);
            }
          }}
          title={`Uninstall ${displayEngine.display_name}?`}
          confirmText="Uninstall"
          message={
            dataSizeBytes === 0
              ? `Remove ${displayEngine.display_name} from Audiobook Studio?`
              : dataSizeBytes === null || deleteData
                ? `Remove ${displayEngine.display_name} from Audiobook Studio? Deleted models and caches cannot be undone, and will download again if you reinstall.`
                : `Remove ${displayEngine.display_name} from Audiobook Studio? Downloaded models and caches stay on disk so reinstalling will not need a new download.`
          }
        >
          <div className="confirm-modal__options">
            {dataSizeBytes !== 0 && (
              <label className="uninstall-data-option">
                <span className="uninstall-data-option__lead">
                  <input
                    type="checkbox"
                    checked={deleteData}
                    onChange={(e) => setDeleteData(e.target.checked)}
                    aria-describedby={`uninstall-note-${displayEngine.engine_id}`}
                  />
                  <span className="uninstall-data-option__label">
                    Also delete downloaded models and caches
                  </span>
                </span>
                {dataSizeBytes !== null && Number.isFinite(dataSizeBytes) && dataSizeBytes >= 0 && (
                  <span className="uninstall-data-option__size">
                    {(() => {
                      const units = ['B', 'KB', 'MB', 'GB'];
                      let val = dataSizeBytes;
                      let unitIdx = 0;
                      while (val >= 1024 && unitIdx < units.length - 1) {
                        val /= 1024;
                        unitIdx += 1;
                      }
                      const formatted = new Intl.NumberFormat(undefined, {
                        maximumFractionDigits: 1,
                      }).format(val);
                      return `${formatted} ${units[unitIdx]}`;
                    })()}
                  </span>
                )}
              </label>
            )}
            <p
              className="confirm-modal__quiet-note"
              id={`uninstall-note-${displayEngine.engine_id}`}
            >
              Settings and API keys are kept, so reinstalling picks them up.
            </p>
          </div>
        </ConfirmModal>

        {/* Plugin Developer Panel */}
        {engine.dev?.enabled && (
          <EngineDevPanel
            engine={displayEngine}
            activeScenario={activeScenario}
            onScenarioSelect={setActiveScenario}
            logs={devLogs}
            onAddLog={addDevLog}
          />
        )}

        <PluginTrustModal
          isOpen={depsModal.open}
          preview={depsModal.preview}
          mode="install-deps"
          onCancel={() => setDepsModal({ open: false, preview: null })}
          onConfirm={async () => {
            setDepsModal({ open: false, preview: null });
            setInstalling(true);
            try {
              const res = await api.installEngineDependencies(displayEngine.engine_id);
              onShowNotification?.(res.message || 'Dependency installation completed.');
            } catch (err: any) {
              const msg = getErrorMessage(err);
              if (engine.dev?.enabled) addDevLog(`Error: ${msg}`);
              onShowNotification?.(`Installation failed: ${msg}`);
            } finally {
              await onUpdate();
              setInstalling(false);
            }
          }}
        />
      </div>
    </div>
  );
};
