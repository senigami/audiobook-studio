import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssemblyOutputOptions } from '@/pages/Book/components/AssemblyOutputOptions';
import { api } from '@/api';
import type { FinishingSettings, ProjectFinishing } from '@/types/finishing';

const presets = [
  { id: 'm4b', label: 'M4B audiobook', detail: 'One file with chapter markers' },
  { id: 'acx', label: 'ACX', detail: 'One MP3 per chapter, 192 kbps, 44.1 kHz, mono, in a zip' },
  { id: 'podcast', label: 'Podcast', detail: 'One MP3, 128 kbps, 44.1 kHz, mono' },
  { id: 'custom', label: 'Custom', detail: 'Choose the format and quality' },
];

function finishing(settings: Partial<FinishingSettings> = {}): ProjectFinishing {
  return { settings: { version: 1, export_preset: 'm4b', custom: null, silence_trim: 'off', normalize_loudness: false, ...settings }, presets };
}

describe('AssemblyOutputOptions', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the presets the server offers with the saved one picked', async () => {
    vi.spyOn(api, 'getProjectFinishing').mockResolvedValue(finishing({ export_preset: 'acx' }));
    render(<AssemblyOutputOptions projectId="book-1" />);

    expect(await screen.findByRole('radio', { name: /ACX/ })).toBeChecked();
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(screen.queryByRole('group', { name: 'Custom preset' })).toBeNull();
  });

  it('saves a picked preset', async () => {
    vi.spyOn(api, 'getProjectFinishing').mockResolvedValue(finishing());
    const update = vi.spyOn(api, 'updateProjectFinishing').mockImplementation(
      async (_id, patch) => ({ ...finishing().settings, ...patch }),
    );
    render(<AssemblyOutputOptions projectId="book-1" />);

    fireEvent.click(await screen.findByRole('radio', { name: /Podcast/ }));

    expect(update).toHaveBeenCalledWith('book-1', { export_preset: 'podcast' });
    await waitFor(() => expect(screen.getByRole('radio', { name: /Podcast/ })).toBeChecked());
  });

  it('shows the custom options only for Custom and saves a change to one', async () => {
    vi.spyOn(api, 'getProjectFinishing').mockResolvedValue(
      finishing({ export_preset: 'custom', custom: { format: 'mp3', bitrate_kbps: 128, sample_rate: 44100, channels: 1 } }),
    );
    const update = vi.spyOn(api, 'updateProjectFinishing').mockImplementation(
      async (_id, patch) => ({ ...finishing({ export_preset: 'custom' }).settings, ...patch }),
    );
    render(<AssemblyOutputOptions projectId="book-1" />);

    fireEvent.change(await screen.findByLabelText('Bitrate'), { target: { value: '192' } });

    expect(update).toHaveBeenCalledWith('book-1', {
      custom: { format: 'mp3', bitrate_kbps: 192, sample_rate: 44100, channels: 1 },
    });
  });

  it('shows silence trim off by default and saves a picked strength', async () => {
    vi.spyOn(api, 'getProjectFinishing').mockResolvedValue(finishing());
    const update = vi.spyOn(api, 'updateProjectFinishing').mockImplementation(
      async (_id, patch) => ({ ...finishing().settings, ...patch }),
    );
    render(<AssemblyOutputOptions projectId="book-1" />);

    const trim = await screen.findByRole('combobox', { name: 'Trim silence' });
    expect(trim).toHaveValue('off');
    fireEvent.change(trim, { target: { value: 'medium' } });

    expect(update).toHaveBeenCalledWith('book-1', { silence_trim: 'medium' });
    await waitFor(() => expect(trim).toHaveValue('medium'));
  });

  it('shows normalize off by default and saves it when switched on', async () => {
    vi.spyOn(api, 'getProjectFinishing').mockResolvedValue(finishing());
    const update = vi.spyOn(api, 'updateProjectFinishing').mockImplementation(
      async (_id, patch) => ({ ...finishing().settings, ...patch }),
    );
    render(<AssemblyOutputOptions projectId="book-1" />);

    const normalize = await screen.findByRole('switch', { name: 'Normalize loudness' });
    expect(normalize).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(normalize);

    expect(update).toHaveBeenCalledWith('book-1', { normalize_loudness: true });
    await waitFor(() => expect(normalize).toHaveAttribute('aria-checked', 'true'));
  });

  it('puts the old choice back when the save fails', async () => {
    vi.spyOn(api, 'getProjectFinishing').mockResolvedValue(finishing());
    vi.spyOn(api, 'updateProjectFinishing').mockRejectedValue(new Error('nope'));
    render(<AssemblyOutputOptions projectId="book-1" />);

    fireEvent.click(await screen.findByRole('radio', { name: /ACX/ }));

    await waitFor(() => expect(screen.getByRole('radio', { name: /M4B audiobook/ })).toBeChecked());
  });

  it('stays hidden when the settings cannot be read', async () => {
    const load = vi.spyOn(api, 'getProjectFinishing').mockRejectedValue(new Error('offline'));
    const { container } = render(<AssemblyOutputOptions projectId="book-1" />);

    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
