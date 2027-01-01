import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { SettingsRoute } from '@/pages/Settings/SettingsRoute';
import type { LocalInsights, TtsEngine } from '@/types';

const insights: LocalInsights = {
  insights_version: 1,
  library: { books: 2, chapters: 12, chapters_rendered: 9, words_rendered: 45210, audio_seconds: 5 * 3600 + 120 },
  render_speed: [
    { engine: 'xtts', renders: 40, audio_seconds: 7200, render_seconds: 3600, speed_ratio: 2, chars_per_second: 30 },
    { engine: 'bare', renders: 1, audio_seconds: 0, render_seconds: 10, speed_ratio: null, chars_per_second: 10 },
  ],
  voices: [{ voice: 'Aria', renders: 31, words: 30100, audio_seconds: 3600 }],
  sample_window_days: 180,
};

const answer = (body: unknown, ok = true) =>
  vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => body }) as Response);

const open = () => render(
  <MemoryRouter initialEntries={['/settings/insights']}>
    <SettingsRoute
      settings={undefined}
      engines={[{ engine_id: 'xtts', display_name: 'XTTS Local' } as TtsEngine]}
      onRefresh={() => {}}
    />
  </MemoryRouter>,
);

describe('Insights pane', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows what was produced, each engine speed and each voice from one local request', async () => {
    const fetchMock = answer(insights);
    vi.stubGlobal('fetch', fetchMock);
    open();

    const produced = await screen.findByRole('region', { name: 'Produced' });
    expect(within(produced).getByText('5h 2m')).toBeTruthy();
    expect(within(produced).getByText('45,210')).toBeTruthy();
    expect(within(produced).getByText('9 of 12')).toBeTruthy();
    expect(within(produced).getByText(/nothing is sent anywhere/i)).toBeTruthy();

    const speed = screen.getByRole('region', { name: 'Render speed' });
    expect(within(speed).getByText('XTTS Local')).toBeTruthy();
    expect(within(speed).getByText('2× real time')).toBeTruthy();
    expect(within(speed).getByText('Not measured')).toBeTruthy();

    const voices = screen.getByRole('region', { name: 'Voice usage' });
    expect(within(voices).getByText('Aria')).toBeTruthy();
    expect(within(voices).getByText('31 renders · 30,100 words')).toBeTruthy();

    // Every request stays on this machine's own server.
    const urls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(urls).toContain('/api/system/insights');
    expect(urls.every((url) => url.startsWith('/api/'))).toBe(true);
  });

  it('says so when nothing has rendered yet', async () => {
    vi.stubGlobal('fetch', answer({ ...insights, render_speed: [], voices: [] }));
    open();

    expect(await screen.findByText('No renders yet')).toBeTruthy();
    expect(screen.getByText('No voices used yet')).toBeTruthy();
  });

  it('reports a failed read instead of showing zeroes', async () => {
    vi.stubGlobal('fetch', answer({ detail: 'boom' }, false));
    open();

    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be read/i);
  });
});
