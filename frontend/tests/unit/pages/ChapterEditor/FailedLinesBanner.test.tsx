import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@/api', () => ({
  api: {
    fetchScriptView: vi.fn(),
    generateSegments: vi.fn().mockResolvedValue({}),
  },
}));

import { api } from '@/api';
import { FailedLinesBanner } from '@/pages/ChapterEditor/components/DirectorsConsole/FailedLinesBanner';
import { explainFailure, dominantCode, latestFailedRender } from '@/pages/ChapterEditor/components/DirectorsConsole/failureRecovery';

function spans(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    id: `s${i}`, order_index: i, text: `t${i}`, sanitized_text: `t${i}`, character_id: null,
    speaker_profile_name: null, status: 'rendered', audio_file_path: null, audio_generated_at: null,
    char_count: 10, sanitized_char_count: 10,
  }));
}

function jobWith(map: Record<string, unknown>) {
  return { id: 'j1', status: 'failed', chapter_id: 'c1', engine: 'any-engine', active_segments_map: map } as any;
}

function renderBanner(job: any, onSwitchVoice = vi.fn(), onOpenEngineSettings = vi.fn()) {
  render(<FailedLinesBanner job={job} onSwitchVoice={onSwitchVoice} onOpenEngineSettings={onOpenEngineSettings} />);
  return { onSwitchVoice, onOpenEngineSettings };
}

describe('FailedLinesBanner (U6 guided failure recovery)', () => {
  beforeEach(() => {
    vi.mocked(api.fetchScriptView).mockResolvedValue({ chapter_id: 'c1', base_revision_id: null, paragraphs: [], spans: spans(5) } as any);
    vi.mocked(api.generateSegments).mockClear();
  });

  it('names the failed lines and the reason in plain words, retries only those', async () => {
    renderBanner(jobWith({
      s1: { phase: 'failed', progress: 1, eta_seconds: null, reason_code: 'timeout' },
      s3: { phase: 'failed', progress: 1, eta_seconds: null, reason_code: 'timeout' },
    }));
    expect(await screen.findByText('2 of 5 lines failed')).toBeInTheDocument();
    expect(screen.getByText(/the voice engine timed out/i)).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('failed-lines-retry'));
    expect(api.generateSegments).toHaveBeenCalledWith(['s1', 's3']);
  });

  it('offers engine settings for engine_unavailable', async () => {
    const { onOpenEngineSettings } = renderBanner(jobWith({ s0: { phase: 'failed', progress: 1, eta_seconds: null, reason_code: 'engine_unavailable' } }));
    await userEvent.click(await screen.findByTestId('failed-lines-engine-settings'));
    expect(onOpenEngineSettings).toHaveBeenCalled();
  });

  it('offers switch voice for invalid_request', async () => {
    const { onSwitchVoice: onSwitch } = renderBanner(jobWith({ s0: { phase: 'failed', progress: 1, eta_seconds: null, reason_code: 'invalid_request' } }));
    await userEvent.click(await screen.findByTestId('failed-lines-switch-voice'));
    expect(onSwitch).toHaveBeenCalled();
  });

  it('never shows raw backend text, and falls back for an unknown code', async () => {
    renderBanner(jobWith({ s0: { phase: 'failed', progress: 1, eta_seconds: null, reason_code: 'Traceback /Users/x' } }));
    expect(await screen.findByText(/the render did not finish/i)).toBeInTheDocument();
    expect(screen.queryByText(/Traceback/)).toBeNull();
  });

  it('renders nothing when no line failed', async () => {
    renderBanner(jobWith({ s0: { phase: 'done', progress: 1, eta_seconds: 0 } }));
    await waitFor(() => expect(api.fetchScriptView).toHaveBeenCalled());
    expect(screen.queryByTestId('failed-lines-banner')).toBeNull();
  });
});

describe('failureRecovery', () => {
  it('maps every backend code and picks the most common', () => {
    for (const code of ['timeout', 'engine_unavailable', 'invalid_request', 'synthesis_failed']) {
      expect(explainFailure(code).reason).not.toMatch(/render did not finish/);
    }
    expect(dominantCode(['timeout', 'invalid_request', 'invalid_request', 'nope'])).toBe('invalid_request');
  });
});

describe('latestFailedRender', () => {
  const job = (id: string, status: string, created_at: number) => ({ id, status, created_at } as any);

  it('shows a newer failure even when an older render succeeded', () => {
    expect(latestFailedRender([job('old', 'done', 100), job('new', 'failed', 200)])?.id).toBe('new');
  });

  it('hides an older failure once a newer render succeeded', () => {
    expect(latestFailedRender([job('old', 'failed', 100), job('new', 'done', 200)])).toBeUndefined();
  });

  it('hides the failure while any render for the chapter is still active', () => {
    expect(latestFailedRender([job('f', 'failed', 200), job('q', 'queued', 100)])).toBeUndefined();
  });
});
