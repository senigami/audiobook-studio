import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AssemblyPanel } from '@/pages/ProjectDetail/components/AssemblyPanel';

const file = 'The Harbor Lamp_70383c54_2026-12-30_11-43-41.m4b';
const panel = () => render(
  <AssemblyPanel
    availableAudiobooks={[{ filename: file, title: 'The Harbor Lamp', url: '/a.m4b', duration_seconds: 14, size_bytes: 130000 }] as never}
    onStartAssembly={vi.fn()}
    onDeleteAudiobook={vi.fn()}
    onUpdateMetadata={vi.fn()}
    formatLength={() => '14s'}
    formatFileSize={() => '127.0 KB'}
    formatRelativeTime={() => '28m ago'}
  />,
);

describe('AssemblyPanel width', () => {
  const original = window.matchMedia;
  afterEach(() => { window.matchMedia = original; });

  it('is a list with named buttons and the whole file name on a phone', () => {
    window.matchMedia = ((query: string) => ({
      matches: query === '(max-width: 768px)', addEventListener: vi.fn(), removeEventListener: vi.fn(),
    })) as never;
    panel();

    expect(screen.queryByRole('table')).toBeNull();
    const item = within(screen.getByRole('list', { name: 'Assemblies' })).getByRole('listitem');
    expect(within(item).getByText(file)).toBeTruthy();
    expect(within(item).getByText('14s · 127.0 KB · 28m ago')).toBeTruthy();
    expect(within(item).getByRole('button', { name: 'Download The Harbor Lamp' }).textContent).toContain('Download');
    expect(within(item).getByRole('button', { name: 'Delete The Harbor Lamp' }).textContent).toContain('Delete');
  });

  it('keeps the table when wide', () => {
    panel();
    expect(screen.getByRole('table')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Assemblies' })).toBeNull();
  });
});
