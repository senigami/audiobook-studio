import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AddVariantModal, NewVoiceModal } from '@/pages/Voices/components/VoiceModals';
import type { TtsEngine } from '@/types';

vi.mock('@/api', () => ({ api: {} }));

const engines = [
  { engine_id: 'passer', display_name: 'Passes Lines On', enabled: true, status: 'ready', behavior: { features: ['delegation_only'] } },
  { engine_id: 'speaker', display_name: 'Speaks', enabled: true, status: 'ready', behavior: { features: [] } },
] as unknown as TtsEngine[];

describe('an engine that only passes lines on', () => {
  it('is not offered in New voice or Add variant', () => {
    const common = { isOpen: true, onClose: vi.fn(), value: '', onChange: vi.fn(), engine: 'speaker', onEngineChange: vi.fn(), engines, onSubmit: vi.fn() } as const;
    render(<><NewVoiceModal {...common} isCreating={false} /><AddVariantModal {...common} speakerName="V" isAdding={false} /></>);
    expect(screen.getAllByRole('option', { name: 'Speaks' })).toHaveLength(2);
    expect(screen.queryByRole('option', { name: 'Passes Lines On' })).not.toBeInTheDocument();
  });
});
