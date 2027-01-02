import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AcxStatusCapsule } from '@/pages/Book/components/AcxStatusCapsule';
import { api } from '@/api';
import type { ChapterLoudness } from '@/types/finishing';

const chapter = { id: 'c1', project_id: 'p1', title: 'Salt and Iron', audio_file_path: 'chapter.wav' };

const loudness: ChapterLoudness = {
  version: 1,
  measured: { rms_db: -20.5, true_peak_db: -3.2, noise_floor_db: -40 },
  acx: {
    verdict: 'fail',
    checks: [
      { id: 'rms', value: -20.5, min: -23, max: -18, verdict: 'pass' },
      { id: 'peak', value: -3.2, min: null, max: -3, verdict: 'warn' },
      { id: 'noise_floor', value: -40, min: null, max: -60, verdict: 'fail' },
    ],
  },
};

describe('AcxStatusCapsule', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['pass', 'ACX ready'],
    ['warn', 'ACX close'],
    ['fail', 'ACX issues'],
    ['unknown', 'ACX not checked'],
    [undefined, 'ACX not checked'],
  ] as const)('reads %s as "%s" and measures nothing until opened', (status, label) => {
    const load = vi.spyOn(api, 'getChapterLoudness');
    render(<AcxStatusCapsule chapter={{ ...chapter, acx_status: status }} />);

    expect(screen.getByRole('button')).toHaveTextContent(label);
    expect(load).not.toHaveBeenCalled();
  });

  it('shows each measurement beside its limit when opened, and takes the measured verdict', async () => {
    const load = vi.spyOn(api, 'getChapterLoudness').mockResolvedValue(loudness);
    render(<AcxStatusCapsule chapter={{ ...chapter, acx_status: 'unknown' }} />);

    fireEvent.click(screen.getByRole('button'));

    const panel = await screen.findByRole('group', { name: 'ACX measurements for Salt and Iron' });
    await within(panel).findByText('Loudness (RMS): -20.5 dB');
    expect(load).toHaveBeenCalledWith('p1', 'c1', 'chapter.wav');
    expect(within(panel).getByText('ACX asks for -23 dB to -18 dB')).toBeInTheDocument();
    expect(within(panel).getByText('Peak: -3.2 dB')).toBeInTheDocument();
    expect(within(panel).getByText('ACX asks for -3 dB or lower')).toBeInTheDocument();
    expect(within(panel).getByText('Noise floor: -40 dB')).toBeInTheDocument();
    expect(within(panel).getAllByText(/^(Pass|Close|Fail)$/).map((el) => el.textContent)).toEqual(['Pass', 'Close', 'Fail']);
    expect(screen.getByRole('button')).toHaveTextContent('ACX issues');
  });

  it('says so when the chapter cannot be measured and keeps the status unknown', async () => {
    vi.spyOn(api, 'getChapterLoudness').mockRejectedValue(new Error('Loudness unavailable'));
    render(<AcxStatusCapsule chapter={{ ...chapter, acx_status: 'unknown' }} />);

    fireEvent.click(screen.getByRole('button'));

    expect(await screen.findByText('Couldn’t measure this chapter.')).toBeInTheDocument();
    expect(screen.getByRole('button')).toHaveTextContent('ACX not checked');
  });

  it('closes on Escape and on a press outside', async () => {
    vi.spyOn(api, 'getChapterLoudness').mockResolvedValue(loudness);
    render(<AcxStatusCapsule chapter={{ ...chapter, acx_status: 'pass' }} />);
    const button = screen.getByRole('button');

    fireEvent.click(button);
    await screen.findByRole('group');
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(screen.queryByRole('group')).toBeNull();

    fireEvent.click(button);
    await screen.findByRole('group');
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(screen.queryByRole('group')).toBeNull());
  });
});
