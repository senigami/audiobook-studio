import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { EngineVerifyBanner } from '@/app/EngineVerifyBanner';
import type { TtsEngine } from '@/types';

vi.mock('@/api', () => ({
  api: { verifyEngine: vi.fn() },
}));

function engine(overrides: Partial<TtsEngine>): TtsEngine {
  return {
    engine_id: 'xtts',
    display_name: 'XTTS',
    status: 'unverified',
    verified: false,
    enabled: true,
    health_message: 'Engine was updated since it was last verified. Please re-verify.',
    ...overrides,
  } as TtsEngine;
}

function renderBanner(engines: TtsEngine[], { path = '/library', onRefresh = vi.fn() } = {}) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <EngineVerifyBanner engines={engines} onRefresh={onRefresh} />
    </MemoryRouter>,
  );
  return { onRefresh };
}

describe('EngineVerifyBanner', () => {
  beforeEach(() => {
    vi.mocked(api.verifyEngine).mockReset();
  });

  it('shows nothing when every enabled engine is verified or the unverified one is off', () => {
    renderBanner([
      engine({ engine_id: 'a', status: 'ready', verified: true }),
      engine({ engine_id: 'b', enabled: false }),
    ]);
    expect(screen.queryByTestId('engine-verify-banner')).toBeNull();
  });

  it('names the engine and the reason, with a link to the Engines page', () => {
    renderBanner([engine({})]);
    const banner = screen.getByTestId('engine-verify-banner');
    expect(banner).toHaveTextContent('XTTS');
    expect(banner).toHaveTextContent('Engine was updated since it was last verified.');
    expect(screen.getByRole('link', { name: /engines page/i })).toHaveAttribute('href', '/engines');
  });

  it('does not claim a lost verification for an engine that was never verified', () => {
    renderBanner([engine({ health_message: null as unknown as string })]);
    const banner = screen.getByTestId('engine-verify-banner');
    expect(banner).toHaveTextContent('XTTS needs to be verified before it can be used.');
    expect(banner).toHaveTextContent('It has not been verified yet.');
    expect(banner).not.toHaveTextContent(/again|no longer applies/);
  });

  it('gives the reason the TTS Server records in verification_error (#568)', () => {
    renderBanner([
      engine({
        health_message: undefined,
        verification_error: 'Engine settings changed since it was last verified. Please re-verify.',
      }),
    ]);
    const banner = screen.getByTestId('engine-verify-banner');
    expect(banner).toHaveTextContent('Engine settings changed since it was last verified.');
    expect(banner).not.toHaveTextContent('It has not been verified yet.');
  });

  it('lists every engine that lost its verification', () => {
    renderBanner([engine({}), engine({ engine_id: 'voxtral', display_name: 'Voxtral', health_message: 'Engine settings changed since it was last verified. Please re-verify.' })]);
    const banner = screen.getByTestId('engine-verify-banner');
    expect(banner).toHaveTextContent('XTTS');
    expect(banner).toHaveTextContent('Voxtral');
    expect(banner).toHaveTextContent('Engine settings changed');
  });

  it('verifies in place and reports success', async () => {
    vi.mocked(api.verifyEngine).mockResolvedValue({ ok: true });
    const { onRefresh } = renderBanner([engine({})]);

    fireEvent.click(screen.getByRole('button', { name: /verify now/i }));

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('XTTS verified.'));
    expect(api.verifyEngine).toHaveBeenCalledWith('xtts');
    expect(onRefresh).toHaveBeenCalled();
  });

  it('reports a failed verification with the reason', async () => {
    vi.mocked(api.verifyEngine).mockResolvedValue({ ok: false, error: 'No test assets found' });
    renderBanner([engine({})]);

    fireEvent.click(screen.getByRole('button', { name: /verify now/i }));

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Verification failed: No test assets found'));
  });

  it('can be dismissed', () => {
    renderBanner([engine({})]);
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(screen.queryByTestId('engine-verify-banner')).toBeNull();
  });

  it('stays out of the way on the Engines page', () => {
    renderBanner([engine({})], { path: '/engines' });
    expect(screen.queryByTestId('engine-verify-banner')).toBeNull();
  });
  // #622: Verify now says the model is loading, as the engine row does (#586).
  it('says the voice model is loading while it verifies an engine whose model is cold', async () => {
    let finish: (value: unknown) => void = () => {};
    vi.mocked(api.verifyEngine).mockReturnValue(new Promise((resolve) => { finish = resolve; }) as never);
    renderBanner([engine({ model_warm: false })]);

    fireEvent.click(screen.getByRole('button', { name: /verify now/i }));
    expect(await screen.findByText('Loading the voice model, this can take about a minute.')).toBeInTheDocument();

    finish({ ok: true });
    await waitFor(() => expect(screen.queryByText('Loading the voice model, this can take about a minute.')).toBeNull());
  });

  it('says nothing about loading when the model is already warm', async () => {
    let finish: (value: unknown) => void = () => {};
    vi.mocked(api.verifyEngine).mockReturnValue(new Promise((resolve) => { finish = resolve; }) as never);
    renderBanner([engine({ model_warm: true })]);

    fireEvent.click(screen.getByRole('button', { name: /verify now/i }));
    expect(await screen.findByRole('button', { name: /verifying/i })).toBeInTheDocument();
    expect(screen.queryByText('Loading the voice model, this can take about a minute.')).toBeNull();
    finish({ ok: true });
    await waitFor(() => expect(screen.queryByRole('button', { name: /verifying/i })).toBeNull());
  });
});
