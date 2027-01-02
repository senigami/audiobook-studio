export type ExportFormat = 'm4b' | 'mp3' | 'mp3_chapters';

export type SilenceTrim = 'off' | 'light' | 'medium' | 'strong';

export interface CustomExportPreset {
  format: ExportFormat;
  bitrate_kbps: number;
  sample_rate: number;
  channels: number;
}

export interface ExportPresetOption {
  id: string;
  label: string;
  detail: string;
}

/** A book's finishing and export settings (app/domain/projects/finishing.py). */
export interface FinishingSettings {
  version: number;
  export_preset: string;
  custom: CustomExportPreset | null;
  silence_trim: SilenceTrim;
  normalize_loudness: boolean;
}

export interface ProjectFinishing {
  settings: FinishingSettings;
  presets: ExportPresetOption[];
}

export type AcxVerdict = 'pass' | 'warn' | 'fail';
export type AcxStatus = AcxVerdict | 'unknown';

export interface AcxCheck {
  id: 'rms' | 'peak' | 'noise_floor';
  value: number;
  min: number | null;
  max: number | null;
  verdict: AcxVerdict;
}

/** GET .../assets/loudness: one chapter's measurements against the ACX limits. */
export interface ChapterLoudness {
  version: number;
  measured: Record<string, number>;
  acx: { verdict: AcxVerdict; checks: AcxCheck[] };
}
