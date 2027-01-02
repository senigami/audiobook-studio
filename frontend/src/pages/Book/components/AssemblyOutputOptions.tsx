import { useEffect, useState } from 'react';
import { api } from '@/api';
import { emitToast } from '@/utils/toast';
import { Switch } from '@/components/ui/Switch';
import type { CustomExportPreset, ExportFormat, FinishingSettings, ProjectFinishing, SilenceTrim } from '@/types/finishing';

const FORMAT_LABELS: Record<ExportFormat, string> = {
  m4b: 'M4B audiobook',
  mp3: 'One MP3',
  mp3_chapters: 'One MP3 per chapter (zip)',
};
const BITRATES = [64, 96, 128, 192, 256, 320];
const SAMPLE_RATES = [22050, 24000, 44100, 48000];
const TRIM_LABELS: Record<SilenceTrim, string> = { off: 'Off', light: 'Light', medium: 'Medium', strong: 'Strong' };
const DEFAULT_CUSTOM: CustomExportPreset = { format: 'mp3', bitrate_kbps: 128, sample_rate: 44100, channels: 1 };

interface AssemblyOutputOptionsProps {
  projectId: string;
}

/** The book's export preset and finishing steps, shown in the assembly picker and saved as it changes. */
export function AssemblyOutputOptions({ projectId }: AssemblyOutputOptionsProps) {
  const [finishing, setFinishing] = useState<ProjectFinishing | null>(null);

  useEffect(() => {
    let current = true;
    setFinishing(null);
    // A server without these settings still assembles; the options just stay hidden.
    api.getProjectFinishing(projectId).then(
      (loaded) => { if (current) setFinishing(loaded); },
      () => undefined,
    );
    return () => { current = false; };
  }, [projectId]);

  if (!finishing) return null;
  const { settings, presets } = finishing;
  const custom = settings.custom ?? DEFAULT_CUSTOM;

  const save = async (patch: Partial<FinishingSettings>) => {
    const previous = finishing;
    setFinishing({ ...finishing, settings: { ...settings, ...patch } });
    try {
      const saved = await api.updateProjectFinishing(projectId, patch);
      setFinishing((now) => (now ? { ...now, settings: saved } : now));
    } catch (e) {
      setFinishing(previous);
      emitToast(`Couldn’t save the output settings. ${(e as Error).message}`, undefined, { tone: 'error' });
    }
  };
  const saveCustom = (patch: Partial<CustomExportPreset>) => save({ custom: { ...custom, ...patch } });

  return (
    <div className="assembly-options">
      <fieldset className="assembly-options__group">
        <legend>Export preset</legend>
        <div className="assembly-options__list">
          {presets.map((preset) => (
            <label key={preset.id} className="assembly-options__row">
              <input
                type="radio"
                name="export-preset"
                checked={settings.export_preset === preset.id}
                onChange={() => save(preset.id === 'custom' ? { export_preset: 'custom', custom } : { export_preset: preset.id })}
              />
              <span className="assembly-options__text">
                <span className="assembly-options__title">{preset.label}</span>
                <span className="assembly-options__detail">{preset.detail}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {settings.export_preset === 'custom' && (
        <div className="assembly-options__list" role="group" aria-label="Custom preset">
          <label className="assembly-options__row assembly-options__row--control">
            <span className="assembly-options__title">Format</span>
            <select value={custom.format} onChange={(e) => saveCustom({ format: e.target.value as ExportFormat })}>
              {(Object.keys(FORMAT_LABELS) as ExportFormat[]).map((f) => <option key={f} value={f}>{FORMAT_LABELS[f]}</option>)}
            </select>
          </label>
          <label className="assembly-options__row assembly-options__row--control">
            <span className="assembly-options__title">Bitrate</span>
            <select value={custom.bitrate_kbps} onChange={(e) => saveCustom({ bitrate_kbps: Number(e.target.value) })}>
              {BITRATES.map((b) => <option key={b} value={b}>{b} kbps</option>)}
            </select>
          </label>
          {custom.format !== 'm4b' && (
            <>
              <label className="assembly-options__row assembly-options__row--control">
                <span className="assembly-options__title">Sample rate</span>
                <select value={custom.sample_rate} onChange={(e) => saveCustom({ sample_rate: Number(e.target.value) })}>
                  {SAMPLE_RATES.map((r) => <option key={r} value={r}>{(r / 1000).toLocaleString()} kHz</option>)}
                </select>
              </label>
              <label className="assembly-options__row assembly-options__row--control">
                <span className="assembly-options__title">Channels</span>
                <select value={custom.channels} onChange={(e) => saveCustom({ channels: Number(e.target.value) })}>
                  <option value={1}>Mono</option>
                  <option value={2}>Stereo</option>
                </select>
              </label>
            </>
          )}
        </div>
      )}

      <div className="assembly-options__group" role="group" aria-label="Finishing">
        <span className="assembly-options__legend">Finishing</span>
        <div className="assembly-options__list">
          <label className="assembly-options__row assembly-options__row--control">
            <span className="assembly-options__text">
              <span className="assembly-options__title">Trim silence</span>
              <span className="assembly-options__detail">Shortens long pauses in the assembled book. Your rendered chapters stay as they are.</span>
            </span>
            <select
              aria-label="Trim silence"
              value={settings.silence_trim ?? 'off'}
              onChange={(e) => save({ silence_trim: e.target.value as SilenceTrim })}
            >
              {(Object.keys(TRIM_LABELS) as SilenceTrim[]).map((t) => <option key={t} value={t}>{TRIM_LABELS[t]}</option>)}
            </select>
          </label>
          <div className="assembly-options__row assembly-options__row--control">
            <span className="assembly-options__text">
              <span className="assembly-options__title">Normalize loudness</span>
              <span className="assembly-options__detail">Brings each chapter to the level ACX asks for. Your rendered chapters stay as they are.</span>
            </span>
            <Switch
              label="Normalize loudness"
              className="assembly-options__switch"
              checked={Boolean(settings.normalize_loudness)}
              onChange={(next) => save({ normalize_loudness: next })}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
