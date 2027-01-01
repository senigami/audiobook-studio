import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/api';
import { EnginesPanel } from '@/pages/Engines/components/EnginesPanel';
import { ENGINES_CHANGED_EVENT } from '@/utils/engineEvents';

const entry = (over: Record<string, unknown>) => ({
  engine_id: 'alpha', display_name: 'Alpha (Local)', status: 'unverified', verified: false, enabled: false,
  version: '1.0.0', local: true, cloud: false, network: false, languages: ['en'], capabilities: ['synthesis'],
  behavior: {}, resource: {}, author: '', homepage: '', settings_schema: {}, ...over,
});

describe('EnginesPanel during first start', () => {
  afterEach(() => vi.restoreAllMocks());

  it('dims the switch while the engine gets ready and follows the change with no reload', async () => {
    const fetch = vi.spyOn(api, 'fetchEngines')
      .mockResolvedValueOnce([entry({ can_enable: true, first_start: { version: 1, state: 'checking', error: null } })] as never)
      .mockResolvedValue([entry({ enabled: true, verified: true, status: 'ready', first_start: null })] as never);
    render(<EnginesPanel />);

    expect(await screen.findByText('Alpha (Local) is getting ready')).toBeTruthy();
    expect((screen.getByRole('switch', { name: 'Alpha (Local) on' }) as HTMLButtonElement).disabled).toBe(true);

    act(() => { window.dispatchEvent(new Event(ENGINES_CHANGED_EVENT)); });

    expect(await screen.findByText('Ready')).toBeTruthy();
    expect(screen.queryByText('Alpha (Local) is getting ready')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('offers Leave it off beside Try again after a failed check, and saves the engine as off', async () => {
    const failed = entry({ first_start: { version: 1, state: 'failed', error: null } });
    vi.spyOn(api, 'fetchEngines')
      .mockResolvedValueOnce([failed] as never)
      .mockResolvedValue([entry({ first_start: null })] as never);
    const save = vi.spyOn(api, 'updateEngineSettings').mockResolvedValue({} as never);
    render(<EnginesPanel />);

    expect(await screen.findByText("Alpha (Local) couldn't get ready")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Leave it off' }));

    await waitFor(() => expect(screen.queryByText("Alpha (Local) couldn't get ready")).toBeNull());
    expect(save).toHaveBeenCalledWith('alpha', { enabled: false });
  });

  it('keeps the newest answer when an older reload lands last', async () => {
    let answerOld!: (list: unknown) => void;
    vi.spyOn(api, 'fetchEngines')
      .mockImplementationOnce(() => new Promise((resolve) => { answerOld = resolve; }) as never)
      .mockResolvedValue([entry({ enabled: true, verified: true, status: 'ready', first_start: null })] as never);
    render(<EnginesPanel />);
    act(() => { window.dispatchEvent(new Event(ENGINES_CHANGED_EVENT)); });
    expect(await screen.findByText('Ready')).toBeTruthy();

    await act(async () => { answerOld([entry({ first_start: { version: 1, state: 'checking', error: null } })]); });

    expect(screen.getByText('Ready')).toBeTruthy();
    expect(screen.queryByText('Alpha (Local) is getting ready')).toBeNull();
  });
});
