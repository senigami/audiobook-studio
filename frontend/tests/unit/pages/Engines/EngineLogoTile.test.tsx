import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { EngineLogoTile, preferredLogo } from '@/pages/Engines/components/EngineLogoTile';
import { OfficialRegistryPanel } from '@/pages/Engines/components/OfficialRegistryPanel';
import { PluginUpdatesGroup } from '@/pages/Engines/components/PluginUpdates';
import { api } from '@/api';

const MANIFEST = '/api/engines/acme/assets/assets/logo.svg';
const REGISTRY = '/api/engines/registry/tts_acme/logo';

describe('engine logo tile', () => {
  it('prefers the plugin logo, then the registry logo, then nothing', () => {
    expect(preferredLogo(MANIFEST, REGISTRY)).toBe(MANIFEST);
    expect(preferredLogo(undefined, REGISTRY)).toBe(REGISTRY);
    expect(preferredLogo('', null)).toBeNull();
  });

  it('shows the plugin logo in an img tag when both are known', () => {
    const { container } = render(<EngineLogoTile logos={[MANIFEST, REGISTRY]} name="Acme" />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe(MANIFEST);
    expect(container.querySelector('svg')).toBeNull();
  });

  it('falls back to the registry logo, then to the letter, as images fail', () => {
    const { container } = render(<EngineLogoTile logos={[MANIFEST, REGISTRY]} name="acme" />);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')?.getAttribute('src')).toBe(REGISTRY);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('A');
  });

  it('shows the letter when there is no logo', () => {
    const { container } = render(<EngineLogoTile logos={[undefined, null]} name="Acme" />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('A');
  });
});

describe('registry logos on the Engines page', () => {
  it('an "Available to add" row shows its registry logo, and a row without one keeps its letter', async () => {
    vi.spyOn(api, 'fetchOfficialPluginRegistry').mockResolvedValue([
      { id: 'tts_acme', name: 'Acme', summary: '', trust_level: 'official', repo_url: 'https://github.com/senigami/a', logo_url: REGISTRY },
      { id: 'tts_bravo', name: 'Bravo', summary: '', trust_level: 'official', repo_url: 'https://github.com/senigami/b' },
    ]);
    const { findByTestId, getByTestId } = render(<OfficialRegistryPanel onInstallGithubUrl={() => {}} importing={false} />);
    const row = await findByTestId('registry-row-tts_acme');
    await waitFor(() => expect(row.querySelector('img')?.getAttribute('src')).toBe(REGISTRY));
    const plain = getByTestId('registry-row-tts_bravo');
    expect(plain.querySelector('img')).toBeNull();
    expect(plain.querySelector('.inset-nav-row__icon')?.textContent).toBe('B');
  });

  it('an update row prefers the installed plugin logo over the registry logo', () => {
    const item = { engine_id: 'acme', name: 'Acme', installed_version: '1.0.0', available_version: '1.1.0' } as any;
    const model = { rows: [item], states: {}, running: false, pending: [item] } as any;
    const own = render(
      <PluginUpdatesGroup model={model} engines={[{ engine_id: 'acme', logo_url: MANIFEST } as any]} registryLogos={{ acme: REGISTRY }} />,
    );
    expect(own.container.querySelector('img')?.getAttribute('src')).toBe(MANIFEST);
    own.unmount();
    const listed = render(
      <PluginUpdatesGroup model={model} engines={[{ engine_id: 'acme' } as any]} registryLogos={{ acme: REGISTRY }} />,
    );
    expect(listed.container.querySelector('img')?.getAttribute('src')).toBe(REGISTRY);
  });
});
