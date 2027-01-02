import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { VoiceProvenance } from '@/pages/VoiceLab/components/VoiceProvenance';

describe('VoiceProvenance', () => {
  it('shows the source repo, exact revision and license', () => {
    render(<VoiceProvenance metadata={{
      id: 'v1', name: 'Gravel Road', is_untagged: false,
      provenance: {
        source: 'imported',
        hub: {
          version: 1,
          imported: { repo_id: 'jane/voice', revision: '0123456789abcdef0123456789abcdef01234567', license: 'cc-by-4.0' },
          published: { repo_id: 'me/voice', revision: 'feed', license: null },
        },
      },
    }} />);

    expect(screen.getByRole('link', { name: /jane\/voice/ })).toHaveAttribute('href', 'https://huggingface.co/jane/voice');
    expect(screen.getByText('0123456789abcdef0123456789abcdef01234567')).toBeInTheDocument();
    expect(screen.getByText('cc-by-4.0')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /me\/voice/ })).toBeInTheDocument();
    expect(screen.getByText('Not stated')).toBeInTheDocument();
  });

  it('shows nothing for a voice with no Hub record', () => {
    const { container } = render(<VoiceProvenance metadata={{
      id: 'v1', name: 'Gravel Road', is_untagged: false, provenance: { source: 'recorded' },
    }} />);

    expect(container).toBeEmptyDOMElement();
  });
});
