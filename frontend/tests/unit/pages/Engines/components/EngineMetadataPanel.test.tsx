import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EngineMetadataPanel } from '@/pages/Engines/components/EngineMetadataPanel';
import type { TtsEngine } from '@/types';

// senigami/studio-tts-voxtral#1: a plugin's settings panel needs a second link
// ("Open Mistral console") next to its help link.
const engine = { engine_id: 'voxtral', display_name: 'Voxtral', verified: false, status: 'ready' } as unknown as TtsEngine;
const badge = () => ({});

function renderPanel(ui: Record<string, unknown>) {
  render(<EngineMetadataPanel engine={engine} schema={{ 'x-ui': ui }} getBadgeStyles={badge} />);
}

describe('EngineMetadataPanel links', () => {
  it('shows each x-ui link next to the help link, opening in a new tab', () => {
    renderPanel({
      help_label: 'Open Mistral API key instructions',
      help_url: 'https://docs.mistral.ai/getting-started/quickstart/',
      links: [{ label: 'Open Mistral console', url: 'https://console.mistral.ai/api-keys' }],
    });
    expect(screen.getByRole('link', { name: 'Open Mistral API key instructions' })).toHaveAttribute('href', 'https://docs.mistral.ai/getting-started/quickstart/');
    const consoleLink = screen.getByRole('link', { name: 'Open Mistral console' });
    expect(consoleLink).toHaveAttribute('href', 'https://console.mistral.ai/api-keys');
    expect(consoleLink).toHaveAttribute('target', '_blank');
    expect(consoleLink.getAttribute('rel')).toContain('noreferrer');
  });

  it('drops a help link that is not http(s)', () => {
    renderPanel({ summary: 'Cloud voices.', help_url: 'javascript:alert(1)', help_label: 'Help' });
    expect(screen.queryByRole('link', { name: 'Help' })).toBeNull();
  });

  it('drops a link that is not http(s) or has no label', () => {
    renderPanel({
      summary: 'Cloud voices.',
      links: [
        { label: 'Bad', url: 'javascript:alert(1)' },
        { label: '', url: 'https://example.com/' },
        'https://example.com/plain',
      ],
    });
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });
});
