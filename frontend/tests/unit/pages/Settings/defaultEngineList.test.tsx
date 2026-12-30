import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { GeneralSettingsPanel } from '@/pages/Settings/components/GeneralSettingsPanel';
import type { TtsEngine } from '@/types';

vi.mock('@/api', () => ({ api: {} }));

const engines = [
  { engine_id: 'passer', display_name: 'Passes Lines On', enabled: true, status: 'ready', behavior: { features: ['delegation_only'] } },
  { engine_id: 'speaker', display_name: 'Speaks', enabled: true, status: 'ready', behavior: { features: [] } },
] as unknown as TtsEngine[];

describe('Default engine with none stored', () => {
  it('never lists a pass-through engine and says none is set', () => {
    render(<MemoryRouter><GeneralSettingsPanel settings={{ default_engine: '' } as never} engines={engines} onRefresh={vi.fn()} speakerProfiles={[]} speakers={[]} /></MemoryRouter>);
    const select = screen.getByLabelText('Default engine') as HTMLSelectElement;
    expect(select.selectedOptions[0].textContent).toBe("None (each voice's own engine)");
    expect(screen.queryByRole('option', { name: /Passes Lines On/ })).not.toBeInTheDocument();
  });
});
