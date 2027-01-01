export type ExportFormat = 'm4b' | 'mp3' | 'mp3_chapters';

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
}

export interface ProjectFinishing {
  settings: FinishingSettings;
  presets: ExportPresetOption[];
}
