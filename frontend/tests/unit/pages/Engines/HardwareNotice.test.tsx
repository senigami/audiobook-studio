import { act, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { HardwareNotice } from '@/pages/Engines/components/HardwareNotice';

vi.mock('@/api', () => ({ api: { fetchSystemHardware: vi.fn() } }));

const hw = (notice: string | null) => ({ system: 'x', machine: 'y', has_nvidia_gpu: false, notice });

describe('HardwareNotice', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows a different message for each notice value', async () => {
    const texts: string[] = [];
    for (const notice of ['intel_mac', 'no_gpu']) {
      vi.mocked(api.fetchSystemHardware).mockResolvedValue(hw(notice) as any);
      const { container, unmount } = render(<HardwareNotice />);
      await waitFor(() => expect(container).not.toBeEmptyDOMElement());
      texts.push(container.textContent ?? '');
      unmount();
    }
    expect(texts[0]).not.toBe('');
    expect(texts[1]).not.toBe('');
    expect(texts[0]).not.toBe(texts[1]);
  });

  // Settle the component's fetch (resolved or rejected) and its state update, with no timers.
  async function settleFetch() {
    await act(async () => {
      await vi.mocked(api.fetchSystemHardware).mock.results[0]?.value?.catch(() => undefined);
    });
  }

  it('shows nothing on a supported host', async () => {
    vi.mocked(api.fetchSystemHardware).mockResolvedValue(hw(null) as any);
    const { container } = render(<HardwareNotice />);
    await settleFetch();
    expect(api.fetchSystemHardware).toHaveBeenCalledTimes(1);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows nothing when the hardware report fails', async () => {
    vi.mocked(api.fetchSystemHardware).mockRejectedValue(new Error('down'));
    const { container } = render(<HardwareNotice />);
    await settleFetch();
    expect(api.fetchSystemHardware).toHaveBeenCalledTimes(1);
    expect(container).toBeEmptyDOMElement();
  });
});
