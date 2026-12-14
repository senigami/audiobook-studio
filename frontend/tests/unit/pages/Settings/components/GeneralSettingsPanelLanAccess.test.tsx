/**
 * The LAN Access switch saves lan_binding_enabled and surfaces a refusal
 * (the server answers 403 when it is flipped from another device).
 *
 * Mocks: fetch (external network) only. Does NOT mock GeneralSettingsPanel.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GeneralSettingsPanel } from '@/pages/Settings/components/GeneralSettingsPanel';

const baseProps = {
  speakerProfiles: [] as any,
  speakers: [] as any,
  engines: [] as any,
  onRefresh: vi.fn(),
  onShowNotification: vi.fn(),
};

const lanSwitch = (): HTMLButtonElement => {
  const card = screen.getByText('LAN Access').parentElement!.parentElement!.parentElement!;
  return card.querySelector('button[role="switch"]') as HTMLButtonElement;
};

describe('GeneralSettingsPanel LAN Access', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve({ status: 'ok', settings: {} }) }) as any;
  });

  it('reflects the saved value', () => {
    render(<GeneralSettingsPanel {...baseProps} settings={{ safe_mode: false, lan_binding_enabled: true } as any} />);
    expect(lanSwitch().getAttribute('aria-checked')).toBe('true');
  });

  it('turning it on posts lan_binding_enabled=true and refreshes', async () => {
    render(<GeneralSettingsPanel {...baseProps} settings={{ safe_mode: false } as any} />);
    expect(lanSwitch().getAttribute('aria-checked')).toBe('false');
    fireEvent.click(lanSwitch());
    await waitFor(() => expect(baseProps.onRefresh).toHaveBeenCalled());
    const [url, init] = (global.fetch as any).mock.calls[0];
    expect(url).toBe('/api/settings');
    expect(String(init.body)).toBe('lan_binding_enabled=true');
  });

  it('shows an error and does not refresh when the server refuses', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 403, json: () => Promise.resolve({}) }) as any;
    render(<GeneralSettingsPanel {...baseProps} settings={{ safe_mode: false } as any} />);
    fireEvent.click(lanSwitch());
    await waitFor(() => expect(baseProps.onShowNotification).toHaveBeenCalled());
    expect(baseProps.onRefresh).not.toHaveBeenCalled();
  });
});
