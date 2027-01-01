import { useEffect, useState } from 'react';
import { api } from '@/api';
import { emitToast } from '@/utils/toast';
import type { CustomExportPreset, ExportFormat, FinishingSettings, ProjectFinishing } from '@/types/finishing';

const FORMAT_LABELS: Record<ExportFormat, string> = {
  m4b: 'M4B audiobook',
  mp3: 'One MP3',
  mp3_chapters: 'One MP3 per chapter (zip)',
};
const BITRATES = [64, 96, 128, 192, 256, 320];
const SAMPLE_RATES = [22050, 24000, 44100, 48000];
const DEFAULT_CUSTOM: CustomExportPreset = { format: 'mp3', bitrate_kbps: 128, sample_rate: 44100, channels: 1 };

interface AssemblyOutputOptionsProps {
  projectId: string;
}

/** The book's export preset, shown in the assembly picker and saved as it changes. */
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
    </div>
  );
}
