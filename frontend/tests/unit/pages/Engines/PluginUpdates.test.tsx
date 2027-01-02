import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { api, type PluginUpdateStatus } from '@/api';
import { EnginesPanel } from '@/pages/Engines/components/EnginesPanel';
import { lastCheckedText } from '@/pages/Engines/components/usePluginUpdates';

const engine = (over: Record<string, unknown>) => ({
  engine_id: 'alpha', display_name: 'Alpha', status: 'ready', verified: true, enabled: true,
  version: '1.0.0', local: false, cloud: true, network: true, languages: ['en'], capabilities: ['synthesis'],
  behavior: {}, resource: {}, author: '', homepage: '', settings_schema: {}, first_start: null, ...over,
});

const status = (over: Partial<PluginUpdateStatus> = {}): PluginUpdateStatus => ({
  status_version: 1, updates: [], checked_at: 1_800_000_000, last_check_failed: false, ...over,
});

const alphaUpdate = { engine_id: 'alpha', name: 'Alpha', installed_version: '1.0.0', available_version: '1.1.0', whats_new: 'Reads performance cues.' };
const betaUpdate = { engine_id: 'beta', name: 'Beta (Beta)', installed_version: '1.0.1', available_version: '1.1.0', whats_new: '' };

function mockPage(first: PluginUpdateStatus, engines = [engine({}), engine({ engine_id: 'beta', display_name: 'Beta (Beta)', version: '1.0.1' })]) {
  vi.spyOn(api, 'fetchEngines').mockResolvedValue(engines as never);
  vi.spyOn(api, 'fetchOfficialPluginRegistry').mockResolvedValue([] as never);
  vi.spyOn(api, 'fetchEngineConcurrency').mockRejectedValue(new Error('not needed'));
  const check = vi.spyOn(api, 'checkPluginUpdates').mockResolvedValue(first);
  const fetchUpdates = vi.spyOn(api, 'fetchPluginUpdates').mockResolvedValue(first);
  return { check, fetchUpdates };
}

describe('plugin updates on the Engines page', () => {
  afterEach(() => vi.restoreAllMocks());

  it('lists each outdated plugin with the version you have and the one you would get', async () => {
    const { check } = mockPage(status({ updates: [alphaUpdate, betaUpdate] }));
    render(<EnginesPanel />);

    expect(await screen.findByRole('heading', { name: 'Updates available' })).toBeTruthy();
    const row = screen.getByTestId('plugin-update-alpha');
    expect(within(row).getByText('Reads performance cues.')).toBeTruthy();
    expect(within(row).getByText('You have 1.0.0')).toBeTruthy();
    expect(within(row).getByText('New version 1.1.0')).toBeTruthy();
    expect(within(screen.getByTestId('plugin-update-beta')).getByText('Beta (Beta)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Update All' })).toBeTruthy();
    // Opening the page asks once, and leaves the once-a-day rule to the server.
    expect(check).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledWith(false);
  });

  it('Update All updates every outdated plugin, one after the other, and checks each again', async () => {
    const { fetchUpdates } = mockPage(status({ updates: [alphaUpdate, betaUpdate] }));
    let finishAlpha!: (value: unknown) => void;
    const update = vi.spyOn(api, 'updateEnginePlugin')
      .mockImplementationOnce(() => new Promise((resolve) => { finishAlpha = resolve; }) as never)
      .mockResolvedValue({ ok: true, engine_id: 'beta', version: '1.1.0', previous_version: '1.0.1' });
    const verify = vi.spyOn(api, 'verifyEngine').mockResolvedValue({ ok: true });
    render(<EnginesPanel />);

    fireEvent.click(await screen.findByRole('button', { name: 'Update All' }));
    fetchUpdates.mockResolvedValue(status());

    expect(await screen.findByRole('heading', { name: 'Updating plugins' })).toBeTruthy();
    expect(within(screen.getByTestId('plugin-update-alpha')).getByRole('button')).toHaveTextContent('Updating…');
    expect(within(screen.getByTestId('plugin-update-beta')).getByRole('button')).toHaveTextContent('Waiting…');
    expect(update).toHaveBeenCalledTimes(1);

    await act(async () => { finishAlpha({ ok: true, engine_id: 'alpha', version: '1.1.0', previous_version: '1.0.0' }); });

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Plugins updated' })).toBeTruthy());
    expect(update.mock.calls.map(([id]) => id)).toEqual(['alpha', 'beta']);
    expect(verify.mock.calls.map(([id]) => id)).toEqual(['alpha', 'beta']);
    const done = screen.getByTestId('plugin-update-alpha');
    expect(within(done).getByText('Updated')).toBeTruthy();
    expect(within(done).getByText('Now on 1.1.0')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Update All' })).toBeNull();
  });

  it('says why an update failed on its own row and keeps its Update button', async () => {
    mockPage(status({ updates: [alphaUpdate] }));
    const reason = 'The update failed, so the version you had was put back.';
    vi.spyOn(api, 'updateEnginePlugin').mockRejectedValue(new Error(reason));
    const verify = vi.spyOn(api, 'verifyEngine');
    render(<EnginesPanel />);

    fireEvent.click(await screen.findByRole('button', { name: 'Update Alpha' }));

    const row = await screen.findByTestId('plugin-update-alpha');
    expect(await within(row).findByRole('alert')).toHaveTextContent(reason);
    await waitFor(() => expect(within(row).getByRole('button', { name: 'Update Alpha' })).not.toBeDisabled());
    expect(verify).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Updates available' })).toBeTruthy();
  });

  it('says everything is current and when that was checked, and Check now asks again', async () => {
    const { check } = mockPage(status());
    render(<EnginesPanel />);

    const note = await screen.findByTestId('plugin-updates-footnote');
    expect(note).toHaveTextContent('All plugins are up to date.');
    expect(note).toHaveTextContent(`Last checked ${lastCheckedText(1_800_000_000)}.`);
    expect(note).toHaveTextContent('Studio checks once a day when you open this page.');
    expect(screen.queryByTestId('plugin-updates')).toBeNull();

    check.mockResolvedValue(status({ updates: [alphaUpdate] }));
    fireEvent.click(within(note).getByRole('button', { name: 'Check now' }));

    expect(await screen.findByRole('heading', { name: 'Updates available' }, { timeout: 5000 })).toBeTruthy();
    expect(check).toHaveBeenLastCalledWith(true);
    expect(screen.getByTestId('plugin-updates-footnote')).not.toHaveTextContent('All plugins are up to date.');
  });

  it('says so when the check could not reach the internet', async () => {
    mockPage(status({ checked_at: null, last_check_failed: true }));
    render(<EnginesPanel />);

    expect(await screen.findByTestId('plugin-updates-footnote')).toHaveTextContent("Couldn't check for plugin updates.");
  });
});

describe('lastCheckedText', () => {
  it('says today for a check made today and the date otherwise', () => {
    const now = new Date(2027, 0, 1, 15, 0);
    expect(lastCheckedText(new Date(2027, 0, 1, 9, 40).getTime() / 1000, now)).toMatch(/^today at 9:40/);
    expect(lastCheckedText(new Date(2026, 11, 30, 9, 40).getTime() / 1000, now)).toMatch(/^December 30 at 9:40/);
  });
});
