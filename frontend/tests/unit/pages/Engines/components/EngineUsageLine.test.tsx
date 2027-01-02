import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { api, type EngineAccountUsage } from '@/api';
import { EngineCard } from '@/pages/Engines/components/EngineCard';
import { usageLevel, usageText } from '@/pages/Engines/components/useEngineUsage';

const usage = (over: Partial<EngineAccountUsage> = {}): EngineAccountUsage => ({
  version: 1, used: 2500, limit: 10000, unit: 'characters',
  resets_at: Date.UTC(2027, 0, 14, 12) / 1000, plan: 'creator', fetched_at: 1_799_000_000, ...over,
});

const engine = (over: Record<string, unknown> = {}) => ({
  engine_id: 'cloudy', display_name: 'Cloudy', status: 'ready', verified: true, enabled: true,
  version: '1.0.0', local: false, cloud: true, network: true, languages: ['en'], capabilities: ['synthesis'],
  behavior: { features: ['account_usage'] }, resource: {}, author: '', homepage: '', can_enable: true,
  settings_schema: { properties: {} }, first_start: null, ...over,
});

const show = (over: Record<string, unknown> = {}) =>
  render(<EngineCard engine={engine(over) as never} onUpdate={() => undefined} />);

describe('an engine account allowance on the Engines page', () => {
  afterEach(() => vi.restoreAllMocks());

  it('writes the used and total counts and the reset day in plain words', () => {
    expect(usageText(usage(), 'en-GB')).toBe('2,500 of 10,000 characters used · resets 14 January');
    expect(usageText(usage({ limit: null, resets_at: null }), 'en-GB')).toBe('2,500 characters used');
  });

  it('warns under ten percent left and says so when nothing is left', () => {
    expect(usageLevel(usage({ used: 9000 }))).toBe('ok');
    expect(usageLevel(usage({ used: 9001 }))).toBe('low');
    expect(usageText(usage({ used: 9400 }), 'en-GB')).toBe('Running low: 9,400 of 10,000 characters used · resets 14 January');
    expect(usageLevel(usage({ used: 10000 }))).toBe('empty');
    expect(usageText(usage({ used: 10250, resets_at: null }), 'en-GB')).toBe('Your characters for this period are used up');
  });

  it('shows the line on the row and in the settings, asking once', async () => {
    const fetchUsage = vi.spyOn(api, 'fetchEngineUsage').mockResolvedValue({ engine_id: 'cloudy', usage: usage() });
    show();

    const row = await screen.findByTestId('engine-usage-row');
    expect(row.textContent).toContain('2,500 of 10,000 characters used');
    expect(screen.getByTestId('engine-usage-detail').textContent).toContain('creator plan');
    expect(fetchUsage).toHaveBeenCalledTimes(1);
    expect(fetchUsage).toHaveBeenCalledWith('cloudy', false);
  });

  it('Refresh asks the service again, past the server cache', async () => {
    const fetchUsage = vi.spyOn(api, 'fetchEngineUsage')
      .mockResolvedValueOnce({ engine_id: 'cloudy', usage: usage() })
      .mockResolvedValueOnce({ engine_id: 'cloudy', usage: usage({ used: 10000 }) });
    show();
    await screen.findByTestId('engine-usage-row');

    fireEvent.click(screen.getByRole('button', { name: 'Refresh Cloudy allowance', hidden: true }));

    await waitFor(() => expect(screen.getByTestId('engine-usage-row').textContent).toContain('Your characters for this period are used up'));
    expect(fetchUsage).toHaveBeenLastCalledWith('cloudy', true);
    expect(screen.getByTestId('engine-usage-row').className).toContain('engine-usage--empty');
  });

  it('says it could not check when the lookup fails, with no detail', async () => {
    vi.spyOn(api, 'fetchEngineUsage').mockRejectedValue(Object.assign(new Error('Traceback sk_secret'), { status: 502 }));
    show();

    expect((await screen.findByTestId('engine-usage-row')).textContent).toBe('Could not check your allowance.');
  });

  it('shows nothing for an engine that does not report usage', async () => {
    const fetchUsage = vi.spyOn(api, 'fetchEngineUsage').mockResolvedValue({ engine_id: 'cloudy', usage: usage() });
    show({ behavior: { features: ['stock_voices'] } });

    await screen.findByText('Cloudy');
    expect(fetchUsage).not.toHaveBeenCalled();
    expect(screen.queryByTestId('engine-usage-row')).toBeNull();
  });

  it('does not ask before the engine has its key, or when the answer is empty', async () => {
    const fetchUsage = vi.spyOn(api, 'fetchEngineUsage').mockResolvedValue({ engine_id: 'cloudy', usage: null });
    const { unmount } = show({ status: 'needs_setup' });
    expect(fetchUsage).not.toHaveBeenCalled();
    unmount();

    show();
    await waitFor(() => expect(fetchUsage).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('engine-usage-row')).toBeNull();
  });
});
