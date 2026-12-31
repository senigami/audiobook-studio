import { render, screen, fireEvent } from '@testing-library/react';
import { vi, describe, it, expect } from 'vitest';
import { PluginTrustModal } from '@/components/overlays/PluginTrustModal';

const basePreview = {
  engine_id: 'myplugin',
  display_name: 'My Plugin',
  version: '1.2.3',
  requirements: ['torch>=2.0', 'numpy'],
};

describe('PluginTrustModal', () => {
  it('renders all dependency lines', () => {
    render(
      <PluginTrustModal
        isOpen={true}
        preview={basePreview}
        mode="import"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    expect(screen.getByText('torch>=2.0')).toBeTruthy();
    expect(screen.getByText('numpy')).toBeTruthy();
  });

  it('highlights remote dependency lines with REMOTE badge', () => {
    const preview = {
      ...basePreview,
      requirements: ['numpy', 'git+https://github.com/example/repo.git'],
    };
    render(
      <PluginTrustModal
        isOpen={true}
        preview={preview}
        mode="import"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    const remoteBadges = screen.getAllByText('REMOTE');
    expect(remoteBadges.length).toBe(1);
  });

  it('does NOT call onConfirm when Cancel is clicked', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <PluginTrustModal
        isOpen={true}
        preview={basePreview}
        mode="import"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );
    fireEvent.click(screen.getByText('Cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('calls onConfirm ONLY when Install Plugin is clicked', () => {
    const onConfirm = vi.fn();
    render(
      <PluginTrustModal
        isOpen={true}
        preview={basePreview}
        mode="import"
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />
    );
    fireEvent.click(screen.getByText('Install Plugin'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe('PluginTrustModal source line', () => {
  const renderWith = (official?: boolean) =>
    render(
      <PluginTrustModal
        isOpen={true}
        preview={{ ...basePreview, official }}
        mode="import"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    );

  it('says an official install is the reviewed, pinned version', () => {
    renderWith(true);
    expect(screen.getByTestId('plugin-trust-source')).toHaveTextContent('Official. Installs the reviewed version (pinned commit).');
  });

  it('says a community install is not reviewed', () => {
    renderWith(false);
    expect(screen.getByTestId('plugin-trust-source')).toHaveTextContent('Community. Not reviewed; installs the latest code from the repo.');
  });

  it('shows no source line when the source is unknown (zip import)', () => {
    renderWith(undefined);
    expect(screen.queryByTestId('plugin-trust-source')).toBeNull();
  });
});
