import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@/utils/toast', () => ({ emitToast: vi.fn() }));

vi.mock('@/api', () => ({
  api: {
    fetchScriptView: vi.fn(),
    generateSegments: vi.fn().mockResolvedValue({}),
  },
}));

import { api } from '@/api';
import { emitToast } from '@/utils/toast';
import { FailedLinesBanner } from '@/pages/ChapterEditor/components/DirectorsConsole/FailedLinesBanner';
import { explainFailure, dominantCode, failureReasons } from '@/pages/ChapterEditor/components/DirectorsConsole/failureRecovery';

function spans(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    id: `s${i}`, order_index: i, text: `t${i}`, sanitized_text: `t${i}`, character_id: null,
    speaker_profile_name: null, status: 'rendered', audio_file_path: null, audio_generated_at: null,
    char_count: 10, sanitized_char_count: 10,
  }));
}

type Failed = Record<string, string | undefined>;

/** The chapter as the server holds it: the named lines are stored as failed. */
function chapterWith(reasons: Failed, lines = spans(6)) {
  vi.mocked(api.fetchScriptView).mockResolvedValue({
    chapter_id: 'c1', base_revision_id: null, paragraphs: [],
    spans: lines.map((span) => (span.id in reasons ? { ...span, status: 'failed' } : span)),
  } as any);
}

function renderBanner(reasons: Failed, onSwitchVoice = vi.fn(), onOpenEngineSettings = vi.fn(), lines = spans(6)) {
  chapterWith(reasons, lines);
  const view = render(<FailedLinesBanner chapterId="c1" reasons={reasons} onSwitchVoice={onSwitchVoice} onOpenEngineSettings={onOpenEngineSettings} />);
  return { onSwitchVoice, onOpenEngineSettings, view };
}

describe('FailedLinesBanner (U6 guided failure recovery)', () => {
  beforeEach(() => {
    vi.mocked(api.fetchScriptView).mockResolvedValue({ chapter_id: 'c1', base_revision_id: null, paragraphs: [], spans: spans(5) } as any);
    vi.mocked(api.generateSegments).mockClear();
  });

  it('names the failed lines and the reason in plain words, retries only those', async () => {
    renderBanner({ s1: 'timeout', s3: 'timeout' }, vi.fn(), vi.fn(), spans(5));
    expect(await screen.findByText('2 of 5 lines failed')).toBeInTheDocument();
    expect(screen.getByText(/the voice engine timed out/i)).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('failed-lines-retry'));
    expect(api.generateSegments).toHaveBeenCalledWith(['s1', 's3']);
  });

  it('offers engine settings for engine_unavailable', async () => {
    const { onOpenEngineSettings } = renderBanner({ s0: 'engine_unavailable' });
    await userEvent.click(await screen.findByTestId('failed-lines-engine-settings'));
    expect(onOpenEngineSettings).toHaveBeenCalled();
  });

  it('offers switch voice for invalid_request', async () => {
    const { onSwitchVoice: onSwitch } = renderBanner({ s0: 'invalid_request' });
    await userEvent.click(await screen.findByTestId('failed-lines-switch-voice'));
    expect(onSwitch).toHaveBeenCalled();
  });

  it('says the allowance is used up, and offers engine settings, for quota_exceeded', async () => {
    const { onOpenEngineSettings } = renderBanner({ s0: 'quota_exceeded' });
    expect(await screen.findByText(/This engine's allowance for this period is used up\. Wait for it to reset or upgrade your plan with the engine's service\./)).toBeInTheDocument();
    expect(screen.queryByText(/the render did not finish/i)).toBeNull();
    await userEvent.click(screen.getByTestId('failed-lines-engine-settings'));
    expect(onOpenEngineSettings).toHaveBeenCalled();
  });

  it('never shows raw backend text, and falls back for an unknown code', async () => {
    renderBanner({ s0: 'Traceback /Users/x' });
    expect(await screen.findByText(/the render did not finish/i)).toBeInTheDocument();
    expect(screen.queryByText(/Traceback/)).toBeNull();
  });

  it('renders nothing when no line failed', async () => {
    renderBanner({});
    await waitFor(() => expect(api.fetchScriptView).toHaveBeenCalled());
    expect(screen.queryByTestId('failed-lines-banner')).toBeNull();
  });
});

describe('FailedLinesBanner: failed lines list and retry fallback', () => {
  beforeEach(() => {
    vi.mocked(api.generateSegments).mockClear();
    vi.mocked(api.fetchScriptView).mockClear();
  });

  it('Show failed lines lists "Line N · reason" rows and reveals the line on click', async () => {
    const el = document.createElement('span');
    el.setAttribute('data-span-id', 's3');
    el.scrollIntoView = vi.fn();
    document.body.appendChild(el);
    renderBanner({ s3: 'invalid_request', s1: 'invalid_request' });
    await userEvent.click(await screen.findByTestId('failed-lines-toggle'));
    const rows = screen.getAllByRole('button', { name: /^Line \d/ });
    expect(rows.map((r) => r.textContent)).toEqual([
      "Line 2 · this voice can't read that text›",
      "Line 4 · this voice can't read that text›",
    ]);
    await userEvent.click(rows[1]);
    expect(el.scrollIntoView).toHaveBeenCalled();
    el.remove();
  });

  it('numbers lines the way Listen does: a stage direction before them takes no number', async () => {
    const withDirection = spans(6).map((span, i) => (i === 1 ? { ...span, performance_data: { kind: 'stage_direction' } } : span));
    renderBanner({ s3: 'timeout' }, vi.fn(), vi.fn(), withDirection);
    await userEvent.click(await screen.findByTestId('failed-lines-toggle'));
    expect(screen.getByRole('button', { name: /^Line \d/ }).textContent).toMatch(/^Line 3 · /);
  });

  it('the toggle is a disclosure: aria-expanded tracks the list it controls, and the list is not part of the alert', async () => {
    renderBanner({ s2: 'timeout' });
    const toggle = await screen.findByTestId('failed-lines-toggle');
    const list = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    expect(list).not.toBeNull();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(list).not.toBeVisible();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(list).toBeVisible();
    expect(screen.getByRole('alert')).not.toContainElement(list);
  });

  it('counts and retries the failed lines themselves, not their whole batches', async () => {
    chapterWith({ s0: 'timeout', s4: 'timeout' });
    const lines = await api.fetchScriptView('c1');
    vi.mocked(api.fetchScriptView).mockResolvedValue({
      ...lines,
      render_batches: [{ id: 'b0', span_ids: ['s0', 's1', 's2'] }, { id: 'b1', span_ids: ['s3', 's4', 's5'] }],
    } as any);
    render(<FailedLinesBanner chapterId="c1" />);
    expect(await screen.findByText('2 of 6 lines failed')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('failed-lines-retry'));
    expect(api.generateSegments).toHaveBeenCalledWith(['s0', 's4']);
  });

  it('stays while a line is still failed, whatever rendered last', async () => {
    const { view } = renderBanner({ s1: 'timeout' });
    await screen.findByTestId('failed-lines-banner');
    view.rerender(<FailedLinesBanner chapterId="c1" refreshKey="another-line:done" />);
    await waitFor(() => expect(api.fetchScriptView).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId('failed-lines-banner')).toBeInTheDocument();
  });
});

describe('FailedLinesBanner: renders in progress and bursts of updates', () => {
  beforeEach(() => {
    vi.mocked(api.generateSegments).mockClear();
    vi.mocked(api.fetchScriptView).mockClear();
  });

  it('does not offer Retry while a render of the chapter is queued or running', async () => {
    chapterWith({ s1: 'timeout' });
    render(<FailedLinesBanner chapterId="c1" renderActive />);
    expect(await screen.findByTestId('failed-lines-retry')).toBeDisabled();
    expect(screen.getByText(/waits for the current render/)).toBeInTheDocument();
  });

  it('keeps Retry off after it is accepted, until the new render shows up', async () => {
    renderBanner({ s1: 'timeout' });
    const retry = await screen.findByTestId('failed-lines-retry');
    await userEvent.click(retry);
    await waitFor(() => expect(retry).toBeDisabled());
  });

  it('reads the chapter once for a burst of line updates', async () => {
    const { view } = renderBanner({ s1: 'timeout' });
    await screen.findByTestId('failed-lines-banner');
    for (const key of ['1', '2', '3']) view.rerender(<FailedLinesBanner chapterId="c1" refreshKey={key} />);
    await waitFor(() => expect(api.fetchScriptView).toHaveBeenCalledTimes(2));
  });
});

describe('failureRecovery', () => {
  it('maps every backend code and picks the most common', () => {
    for (const code of ['timeout', 'engine_unavailable', 'invalid_request', 'synthesis_failed', 'quota_exceeded']) {
      expect(explainFailure(code).reason).not.toMatch(/render did not finish/);
    }
    expect(dominantCode(['timeout', 'invalid_request', 'invalid_request', 'nope'])).toBe('invalid_request');
  });
});

describe('failureReasons', () => {
  it('keeps why a line failed after a newer render of another line', () => {
    const failed = (code: string) => ({ phase: 'failed', progress: 1, eta_seconds: null, reason_code: code });
    expect(failureReasons([
      { id: 'new', status: 'done', created_at: 200, active_segments_map: { s2: { phase: 'done', progress: 1 } } },
      { id: 'old', status: 'failed', created_at: 100, active_segments_map: { s1: failed('timeout') } },
    ] as any)).toEqual({ s1: 'timeout' });
  });
});

describe('FailedLinesBanner: what a refused retry says', () => {
  const retry = async (error: Error) => {
    vi.mocked(api.generateSegments).mockRejectedValueOnce(error);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderBanner({ s0: 'timeout' });
    await userEvent.click(await screen.findByTestId('failed-lines-retry'));
  };

  beforeEach(() => vi.mocked(emitToast).mockClear());

  it("shows the server's own message", async () => {
    await retry(Object.assign(new Error('Engines are still starting. Try again in a moment.'), { status: 503 }));
    await waitFor(() => expect(emitToast).toHaveBeenCalledWith('Engines are still starting. Try again in a moment.'));
  });

  it.each([
    ['the server cannot be reached', new TypeError('Failed to fetch')],
    ['the server sent no message', Object.assign(new Error('Request failed'), { status: 500 })],
  ])("keeps today's text when %s", async (_label, error) => {
    await retry(error);
    await waitFor(() => expect(emitToast).toHaveBeenCalledWith("Couldn't retry those lines. Check the engine and try again."));
  });
});
