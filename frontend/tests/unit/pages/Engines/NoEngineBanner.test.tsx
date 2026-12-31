import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NoEngineBanner } from '@/pages/Engines/components/NoEngineBanner';
import type { TtsEngine } from '@/types';

const LOADING = 'Loading the voice model, this can take about a minute.';

const xtts = (overrides: Partial<TtsEngine> = {}) => ({
  engine_id: 'xtts', display_name: 'XTTS', local: true, cloud: false, status: 'unverified', verified: false,
  enabled: false, can_enable: false, version: '1.0.0', settings_schema: { properties: {} }, current_settings: {},
  ...overrides,
}) as unknown as TtsEngine;

// #622: the callout's one-click fix verifies first; while that verification
// loads a cold model it says so, with the same line as the engine row (#586).
describe('NoEngineBanner model loading line', () => {
  const clickFix = async (engine: TtsEngine) => {
    let finish: () => void = () => {};
    const onTurnOn = () => new Promise<void>((resolve) => { finish = resolve; });
    render(<NoEngineBanner engines={[engine]} onTurnOn={onTurnOn} />);
    const banner = screen.getByTestId('no-engine-banner');
    fireEvent.click(within(banner).getByRole('button', { name: 'Turn on XTTS' }));
    expect(await within(banner).findByRole('button', { name: 'Checking XTTS…' })).toBeInTheDocument();
    return { banner, finish: () => act(async () => { finish(); }) };
  };

  it('says the voice model is loading while the check loads a cold model', async () => {
    const { banner, finish } = await clickFix(xtts({ model_warm: false }));
    expect(banner).toHaveTextContent(LOADING);
    await finish();
    expect(banner).not.toHaveTextContent(LOADING);
  });

  it('says nothing about loading when the model is warm or reports nothing', async () => {
    const { banner, finish } = await clickFix(xtts({ model_warm: null }));
    expect(banner).not.toHaveTextContent(LOADING);
    await finish();
  });
});
