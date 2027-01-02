import { isDelegationOnly } from '@/pages/Engines/components/engineStatus';
import React, { useState, useMemo } from 'react';
import { fetchOk, emitSaveFailed } from '@/utils/saveFeedback';
import type { Settings as AppSettings, SpeakerProfile, TtsEngine, Speaker } from '@/types';
import { buildVoiceOptions } from '@/utils/voiceProfiles';
import { SettingsGroup, SettingsRow, ToggleButton, NumberStepper, CapHintText, CapRefusalMessage, CapWarningMessage } from '@/pages/Settings/components/SettingsComponents';
import { StatusCapsule } from '@/components/ui/StatusCapsule';
import { api } from '@/api';
import { isParallelCapRefused } from '@/api/capRefusal';
import { capHint, capWarning, PARALLEL_CAP_COPY } from '@/utils/parallelCapCopy';
import { loadThemePref, saveThemePref, type Theme } from '@/utils/theme';
import { isDevModeEnabled, setDevModeEnabled, useDevMode } from '@/utils/devMode';

// Matches the MAX_GLOBAL_CONCURRENT_SYNTHESIS backstop (app/orchestration/scheduler/resources.py:44-46).
const MAX_GLOBAL_PARALLEL_CAP = 8;

interface GeneralSettingsPanelProps {
  settings: AppSettings | undefined;
  speakerProfiles?: SpeakerProfile[];
  speakers?: Speaker[];
  engines?: TtsEngine[];
  onRefresh: () => void;
  onShowNotification?: (message: string) => void;
  /** Largest global cap that is comfortable right now (null until the server answers). */
  globalSafeMax?: number | null;
  /** Largest global cap the server will accept right now (null until it answers). */
  globalHardMax?: number | null;
  /** The global cap in force, saved or automatic (null until the server answers). */
  globalCap?: number | null;
  /** What new renders start under right now; below a saved cap when memory is short (#286). */
  globalRunningCap?: number | null;
  /** True when no number is set in settings or the environment (false until the server answers). */
  globalCapIsAuto?: boolean;
  memoryMeasurable?: boolean;
  onLimitsRefresh?: () => void;
}

export const GeneralSettingsPanel: React.FC<GeneralSettingsPanelProps> = ({ 
  settings, 
  speakerProfiles, 
  speakers = [],
  engines = [], 
  onRefresh, 
  onShowNotification,
  globalSafeMax = null,
  globalHardMax = null,
  globalCap = null,
  globalRunningCap = null,
  globalCapIsAuto = false,
  memoryMeasurable = true,
  onLimitsRefresh,
}) => {
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [capRefusal, setCapRefusal] = useState<string | null>(null);
  const parallelCapMax = Math.min(MAX_GLOBAL_PARALLEL_CAP, globalHardMax ?? MAX_GLOBAL_PARALLEL_CAP);
  const parallelCapHint = capHint({
    safeMax: globalSafeMax,
    hardMax: globalHardMax,
    ceiling: MAX_GLOBAL_PARALLEL_CAP,
    memoryMeasurable,
  });
  // An unset cap is automatic, so the server's resolved value is what is in force.
  const parallelCapValue = settings?.tts_parallel_cap ?? globalCap ?? 1;
  const parallelCapSaved = settings?.tts_parallel_cap != null;
  const showAutomatic = !!settings && !parallelCapSaved && globalCapIsAuto;
  const parallelCapWarning = capWarning({ value: parallelCapValue, safeMax: globalSafeMax, memoryMeasurable });
  // A saved cap is clamped to the hard limit when a render is admitted; say so instead of
  // letting the shown number and the running number disagree silently.
  // A number saved above the fixed ceiling (before it was refused) is held there, not by memory.
  const parallelCapRunning =
    !parallelCapSaved || globalRunningCap == null || globalRunningCap >= parallelCapValue
      ? null
      : globalRunningCap < Math.min(parallelCapValue, MAX_GLOBAL_PARALLEL_CAP)
        ? PARALLEL_CAP_COPY.runningBelowSaved(parallelCapValue, globalRunningCap)
        : PARALLEL_CAP_COPY.runningAtCeiling(parallelCapValue, globalRunningCap);
  const parallelCapDescribedBy =
    [showAutomatic ? 'parallel-cap-automatic' : null, parallelCapRunning ? 'parallel-cap-running' : null, parallelCapHint ? 'parallel-cap-hint' : null, parallelCapWarning ? 'parallel-cap-warning' : null, capRefusal ? 'parallel-cap-error' : null]
      .filter(Boolean)
      .join(' ') || undefined;
  const [theme, setTheme] = useState<Theme>(loadThemePref);
  const devMode = useDevMode();
  const [hfTokenInput, setHfTokenInput] = useState('');
  const hfTokenConfigured = settings?.huggingface_token === '***';

  const handleThemeChange = (val: Theme) => {
    setTheme(val);
    saveThemePref(val);
  };

  const options = useMemo(() =>
    buildVoiceOptions(speakerProfiles || [], speakers, engines),
    [speakerProfiles, speakers, engines]
  );

  const updateBooleanSetting = async (key: 'safe_mode' | 'lan_binding_enabled' | 'ask_before_resuming_jobs', currentValue: boolean) => {
    setSavingKey(key);
    try {
      const formData = new URLSearchParams();
      formData.append(key, (!currentValue).toString());
      const res = await fetch('/api/settings', { method: 'POST', body: formData });
      // The LAN gate answers 403 when this is changed from another device.
      if (!res.ok) throw new Error(`Settings update refused (${res.status})`);
      onRefresh();
    } catch (error) {
      console.error('Failed to update setting', error);
      onShowNotification?.('Settings update failed. Please try again.');
    } finally {
      setSavingKey(null);
    }
  };

  // A refused cap saves nothing, so the stepper keeps showing the stored value;
  // the server's own sentence is shown inline because a toast is gone before a
  // sentence this long is read.
  const updateParallelCap = async (cap: number | null) => {
    setSavingKey('tts_parallel_cap');
    setCapRefusal(null);
    try {
      await api.saveParallelCap(cap);
      onRefresh();
      onLimitsRefresh?.();
    } catch (error) {
      if (isParallelCapRefused(error)) {
        console.info('Cap save refused', error.refusal.correlation_id);
        setCapRefusal(error.refusal.message);
        onRefresh();
        onLimitsRefresh?.();
      } else {
        console.error('Failed to update setting', error);
        onShowNotification?.(PARALLEL_CAP_COPY.genericSaveError);
      }
    } finally {
      setSavingKey(null);
    }
  };

  const saveHfToken = async (value: string) => {
    setSavingKey('huggingface_token');
    try {
      await fetchOk('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ huggingface_token: value }),
      });
      setHfTokenInput('');
      onRefresh();
      onShowNotification?.(value ? 'Hugging Face token saved.' : 'Hugging Face token cleared.');
    } catch (error) {
      console.error('Failed to update setting', error);
      // The field keeps what is really stored; the typed value stays so Try again works.
      emitSaveFailed(
        value ? "Couldn't save the token" : "Couldn't clear the token",
        hfTokenConfigured ? 'Your old token is still in use.' : 'No token was saved.',
        () => void saveHfToken(value),
      );
    } finally {
      setSavingKey(null);
    }
  };

  const updateStringSetting = async (key: 'default_engine' | 'default_speaker_profile', value: string) => {
    setSavingKey(key);
    try {
      if (key === 'default_speaker_profile') {
        const formData = new URLSearchParams();
        formData.append('name', value);
        await fetchOk('/api/settings/default-speaker', { method: 'POST', body: formData });
      } else {
        const formData = new URLSearchParams();
        formData.append(key, value);
        await fetchOk('/api/settings', { method: 'POST', body: formData });
      }
      onRefresh();
    } catch (error) {
      console.error('Failed to update setting', error);
      emitSaveFailed("Couldn't save the setting", 'The previous value is still in use.', () => void updateStringSetting(key, value));
      onRefresh();
    } finally {
      setSavingKey(null);
    }
  };

  // Some plugin manifests (e.g. XTTS) already bake a "(Local)"/"(Cloud)"
  // suffix into display_name; don't double it up for those while still
  // labeling engines whose manifest doesn't.
  const engineLabel = (eng: TtsEngine) => {
    const suffix = eng.cloud ? '(Cloud)' : eng.local ? '(Local)' : '';
    const hasSuffix = suffix && eng.display_name?.trim().endsWith(suffix);
    return suffix && !hasSuffix ? `${eng.display_name} ${suffix}` : eng.display_name;
  };

  // Inset groups, as a macOS System Settings pane (M5). Every change saves at once.
  const waitingOn = options.find((opt) => opt.waiting_on)?.waiting_on;

  return (
    <>
      <SettingsGroup id="settings-appearance" title="Appearance">
        <SettingsRow
          title="Theme"
          description="Light, dark, or follow this computer's setting."
          control={
            <select
              className="settings-select"
              value={theme}
              onChange={(e) => handleThemeChange(e.target.value as Theme)}
              aria-label="Theme"
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          }
        />
      </SettingsGroup>

      <SettingsGroup id="settings-rendering" title="Rendering" footnote="Changes save as you make them.">
        <SettingsRow
          title="Default engine"
          description="Used for new books and lines with no engine of their own."
          control={
            <select
              className="settings-select"
              aria-label="Default engine"
              value={engines.some(eng => eng.engine_id === settings?.default_engine && !isDelegationOnly(eng)) ? settings?.default_engine : ''}
              onChange={(e) => updateStringSetting('default_engine', e.target.value)}
              disabled={savingKey === 'default_engine'}
            >
              {engines.length === 0
                ? <option value="">No engines loaded</option>
                /* With none stored, each line is read by its own voice's engine. */
                : <option value="" disabled>None (each voice's own engine)</option>}
              {engines.filter(eng => !isDelegationOnly(eng)).map(eng => (
                <option key={eng.engine_id} value={eng.engine_id}>
                  {engineLabel(eng)}
                </option>
              ))}
            </select>
          }
        />
        <SettingsRow
          title="Default voice"
          description={waitingOn
            ? `Speaks any line whose character has no voice. ${waitingOn} is getting ready. Voices turn on by themselves.`
            : "Speaks any line whose character has no voice."}
          control={
            <select
              className="settings-select"
              aria-label="Default voice"
              value={settings?.default_speaker_profile || ''}
              onChange={(e) => updateStringSetting('default_speaker_profile', e.target.value)}
              disabled={savingKey === 'default_speaker_profile'}
            >
              <option value="">None</option>
              {options.map(opt => (
                <option
                  key={opt.id}
                  value={opt.value}
                  disabled={opt.disabled}
                  title={opt.disabled_reason}
                >
                  {opt.disabled_label ? `${opt.name} (${opt.disabled_label})` : opt.name}
                </option>
              ))}
            </select>
          }
        />
        <SettingsRow
          title="Stability mode"
          description="Cleans up odd punctuation and broken markup before a voice reads the text, so voices stumble less."
          control={
            <ToggleButton
              ariaLabel="Stability mode"
              enabled={!!settings?.safe_mode}
              busy={savingKey === 'safe_mode'}
              onClick={() => updateBooleanSetting('safe_mode', !!settings?.safe_mode)}
            />
          }
        />
        <SettingsRow
          title="Ask before resuming jobs"
          description="After a restart, Studio asks whether to carry on with jobs that were cut off or drop them. When off, it carries on by itself."
          control={
            <ToggleButton
              ariaLabel="Ask before resuming jobs"
              enabled={!!settings?.ask_before_resuming_jobs}
              busy={savingKey === 'ask_before_resuming_jobs'}
              onClick={() => updateBooleanSetting('ask_before_resuming_jobs', !!settings?.ask_before_resuming_jobs)}
            />
          }
        />
        <SettingsRow
          title="Parallel rendering"
          description="How many segments Studio renders at once, across all engines. 1 renders one at a time."
          hint={
            <>
              {showAutomatic && (
                <CapHintText id="parallel-cap-automatic">{PARALLEL_CAP_COPY.automaticState}</CapHintText>
              )}
              {parallelCapRunning && <CapHintText id="parallel-cap-running">{parallelCapRunning}</CapHintText>}
              {parallelCapHint && <CapHintText id="parallel-cap-hint">{parallelCapHint}</CapHintText>}
              {parallelCapWarning && <CapWarningMessage id="parallel-cap-warning">{parallelCapWarning}</CapWarningMessage>}
              {capRefusal && <CapRefusalMessage id="parallel-cap-error">{capRefusal}</CapRefusalMessage>}
            </>
          }
          control={
            <>
              <NumberStepper
                ariaLabel="Max concurrent segment renders"
                value={parallelCapValue}
                min={1}
                max={parallelCapMax}
                describedBy={parallelCapDescribedBy}
                disabled={savingKey === 'tts_parallel_cap'}
                onStep={(next) => updateParallelCap(next)}
                onInputChange={(raw) => {
                  const parsed = parseInt(raw, 10);
                  if (Number.isNaN(parsed)) return;
                  // Only the fixed ceiling clamps here: a value above the hard limit must reach
                  // the server so its refusal explains why, instead of being lowered silently.
                  const clamped = Math.min(MAX_GLOBAL_PARALLEL_CAP, Math.max(1, parsed));
                  updateParallelCap(clamped);
                }}
              />
              {parallelCapSaved && (
                <button
                  type="button"
                  className="settings-row-btn"
                  disabled={savingKey === 'tts_parallel_cap'}
                  onClick={() => updateParallelCap(null)}
                >
                  {PARALLEL_CAP_COPY.useAutomatic}
                </button>
              )}
            </>
          }
        />
      </SettingsGroup>

      <SettingsGroup id="settings-network" title="Network">
        <SettingsRow
          title="LAN access"
          description="Let other devices on your network make changes, such as editing books and starting renders. They can always browse. Only this computer can change this setting."
          control={
            <ToggleButton
              ariaLabel="LAN access"
              enabled={!!settings?.lan_binding_enabled}
              busy={savingKey === 'lan_binding_enabled'}
              onClick={() => updateBooleanSetting('lan_binding_enabled', !!settings?.lan_binding_enabled)}
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup id="settings-publishing" title="Publishing">
        <SettingsRow
          title="Hugging Face token"
          description={
            (hfTokenConfigured
              ? 'Saved. Used to publish voices to Hugging Face. Enter a new token to replace it, or clear it.'
              : 'Needed to publish voices to Hugging Face. Make a token with write access at huggingface.co/settings/tokens.')
            + ' Studio keeps it on this computer, as plain text in state.json in its data folder, and never shows it again.'
          }
          control={
            <>
              {hfTokenConfigured && <StatusCapsule tone="success">Configured</StatusCapsule>}
              <input
                type="password"
                className="settings-input"
                aria-label="Hugging Face access token"
                placeholder={hfTokenConfigured ? 'Replace token' : 'hf_...'}
                value={hfTokenInput}
                disabled={savingKey === 'huggingface_token'}
                onChange={(e) => setHfTokenInput(e.target.value)}
              />
              <button
                type="button"
                className="settings-row-btn"
                disabled={savingKey === 'huggingface_token' || (!hfTokenInput && !hfTokenConfigured)}
                onClick={() => saveHfToken(hfTokenInput)}
              >
                {savingKey === 'huggingface_token' ? 'Saving…' : hfTokenInput ? 'Save' : 'Clear'}
              </button>
            </>
          }
        />
      </SettingsGroup>

      <SettingsGroup id="settings-developer" title="Developer">
        <SettingsRow
          title="Developer mode"
          description="Shows developer tools: testing pages and debug copy buttons."
          control={
            <ToggleButton
              ariaLabel="Developer mode"
              enabled={devMode}
              busy={false}
              onClick={() => setDevModeEnabled(!isDevModeEnabled())}
            />
          }
        />
      </SettingsGroup>
    </>
  );
};
