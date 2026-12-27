import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { EngineCard } from '@/pages/Engines/components/EngineCard';
import { api } from '@/api';

vi.mock('@/api', () => ({
  api: {
    fetchEngineDataSize: vi.fn(),
    removeEnginePlugin: vi.fn(),
    fetchEngineRequirements: vi.fn().mockResolvedValue({ requirements: [] }),
    fetchEngineSettings: vi.fn().mockResolvedValue({ settings: {}, schema: {} }),
    fetchEngineLogs: vi.fn().mockResolvedValue({ logs: '' }),
  },
}));

const baseEngine: any = {
  engine_id: 'xtts',
  display_name: 'XTTS v2',
  version: '1.0.0',
  built_in: false,
  status: 'ready',
  capabilities: {
    voice_cloning: true,
    multi_speaker: false,
    streaming: false,
  },
};

describe('EngineCard uninstall data dialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('defaults checkbox to ticked, shows size capsule, and sends deleteData: true', async () => {
    vi.mocked(api.fetchEngineDataSize).mockResolvedValue({ bytes: 1825361100 }); // ~1.7 GB
    vi.mocked(api.removeEnginePlugin).mockResolvedValue({ ok: true });

    render(<EngineCard engine={baseEngine} onUpdate={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /xtts v2/i }));
    fireEvent.click(await screen.findByRole('button', { name: /uninstall/i }));

    expect(
      await screen.findByRole('heading', { name: 'Uninstall XTTS v2?' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        'Remove XTTS v2 from Audiobook Studio? Deleted models and caches cannot be undone, and will download again if you reinstall.',
      ),
    ).toBeInTheDocument();

    const checkbox = await screen.findByRole('checkbox', {
      name: /also delete downloaded models and caches/i,
    });
    expect(checkbox).toBeChecked();
    expect(await screen.findByText('1.7 GB')).toBeInTheDocument();
    expect(
      screen.getByText(/settings and api keys are kept, so reinstalling picks them up/i),
    ).toBeInTheDocument();

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^uninstall$/i }));

    await waitFor(() => {
      expect(api.removeEnginePlugin).toHaveBeenCalledWith('xtts', { deleteData: true });
    });
  });

  it('sends deleteData: false when checkbox is unticked', async () => {
    vi.mocked(api.fetchEngineDataSize).mockResolvedValue({ bytes: 1024 * 1024 });
    vi.mocked(api.removeEnginePlugin).mockResolvedValue({ ok: true });

    render(<EngineCard engine={baseEngine} onUpdate={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /xtts v2/i }));
    fireEvent.click(await screen.findByRole('button', { name: /uninstall/i }));

    expect(
      await screen.findByRole('heading', { name: 'Uninstall XTTS v2?' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        'Remove XTTS v2 from Audiobook Studio? Deleted models and caches cannot be undone, and will download again if you reinstall.',
      ),
    ).toBeInTheDocument();

    const checkbox = await screen.findByRole('checkbox', {
      name: /also delete downloaded models and caches/i,
    });
    fireEvent.click(checkbox);
    expect(checkbox).not.toBeChecked();
    expect(
      screen.getByText(
        'Remove XTTS v2 from Audiobook Studio? Downloaded models and caches stay on disk so reinstalling will not need a new download.',
      ),
    ).toBeInTheDocument();

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^uninstall$/i }));

    await waitFor(() => {
      expect(api.removeEnginePlugin).toHaveBeenCalledWith('xtts', { deleteData: false });
    });
  });

  it('hides the checkbox row when deletable size is 0', async () => {
    vi.mocked(api.fetchEngineDataSize).mockResolvedValue({ bytes: 0 });
    vi.mocked(api.removeEnginePlugin).mockResolvedValue({ ok: true });

    render(<EngineCard engine={baseEngine} onUpdate={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /xtts v2/i }));
    fireEvent.click(await screen.findByRole('button', { name: /uninstall/i }));

    await waitFor(() => {
      expect(api.fetchEngineDataSize).toHaveBeenCalledWith('xtts');
    });

    // The row shows until the size arrives, so wait for the answer, not just the request.
    await waitFor(() => {
      expect(
        screen.queryByRole('checkbox', {
          name: /also delete downloaded models and caches/i,
        }),
      ).not.toBeInTheDocument();
    });
    expect(
      screen.getByText('Remove XTTS v2 from Audiobook Studio?'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/settings and api keys are kept, so reinstalling picks them up/i),
    ).toBeInTheDocument();
  });

  it('shows partial-delete warning when uninstall reports data errors', async () => {
    vi.mocked(api.fetchEngineDataSize).mockResolvedValue({ bytes: 1024 * 1024 });
    vi.mocked(api.removeEnginePlugin).mockResolvedValue({
      ok: true,
      data_deleted: false,
      data_error_count: 1,
      data_errors: ['Some downloaded files could not be deleted.'],
    });
    const onShowNotification = vi.fn();

    render(
      <EngineCard
        engine={baseEngine}
        onUpdate={vi.fn()}
        onShowNotification={onShowNotification}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /xtts v2/i }));
    fireEvent.click(await screen.findByRole('button', { name: /uninstall/i }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: /^uninstall$/i }),
    );

    await waitFor(() => {
      expect(onShowNotification).toHaveBeenCalledWith(
        'Uninstalled, but some downloaded files could not be deleted.',
      );
    });
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])(
    'treats non-finite or negative data size (%s) as unknown with no size pill',
    async (badBytes) => {
      vi.mocked(api.fetchEngineDataSize).mockResolvedValue({ bytes: badBytes });

      render(<EngineCard engine={baseEngine} onUpdate={vi.fn()} />);

      fireEvent.click(screen.getByRole('button', { name: /xtts v2/i }));
      fireEvent.click(await screen.findByRole('button', { name: /uninstall/i }));

      await waitFor(() => {
        expect(api.fetchEngineDataSize).toHaveBeenCalledWith('xtts');
      });

      const checkbox = await screen.findByRole('checkbox', {
        name: /also delete downloaded models and caches/i,
      });
      expect(checkbox).toBeInTheDocument();
      expect(document.querySelector('.uninstall-data-option__size')).toBeNull();
    },
  );
});
