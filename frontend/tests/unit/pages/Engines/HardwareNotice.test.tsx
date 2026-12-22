import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { HardwareNotice } from '@/pages/Engines/components/HardwareNotice';

vi.mock('@/api', () => ({ api: { fetchSystemHardware: vi.fn() } }));

const hw = (notice: string | null) => ({ system: 'x', machine: 'y', has_nvidia_gpu: false, notice });

describe('HardwareNotice', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows the Intel Mac message', async () => {
    vi.mocked(api.fetchSystemHardware).mockResolvedValue(hw('intel_mac') as any);
    render(<HardwareNotice />);
    expect(await screen.findByText(
      'This Mac has an Intel processor. XTTS needs Apple Silicon or a PC with an NVIDIA card. You can still use cloud engines like ElevenLabs.',
    )).toBeInTheDocument();
  });

  it('shows the no-graphics-card message', async () => {
    vi.mocked(api.fetchSystemHardware).mockResolvedValue(hw('no_gpu') as any);
    render(<HardwareNotice />);
    expect(await screen.findByText(
      'No supported graphics card found. XTTS will run on the processor, which is much slower. Cloud engines like ElevenLabs are unaffected.',
    )).toBeInTheDocument();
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
