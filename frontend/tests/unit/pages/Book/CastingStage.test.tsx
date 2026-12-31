import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CastingStage } from '@/pages/Book/stages/CastingStage';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import type { SpeakerProfile, TtsEngine } from '@/types';

vi.mock('@/pages/Book/BookDataContext', () => ({
  useBookDataContext: vi.fn(),
}));

vi.mock('@/pages/Book/components/CharactersTab', () => ({
  CharactersTab: ({ pinnedRow, inheritedVoiceLabel }: { pinnedRow?: React.ReactNode | ((rollup: unknown) => React.ReactNode); inheritedVoiceLabel?: string }) => (
    <section aria-label="Character roster">
      <ul>{typeof pinnedRow === 'function' ? pinnedRow({ characters: [], narrator: { line_count: 3, word_count: 12, overridden_line_count: 0 } }) : pinnedRow}</ul>
      <div>Characters &amp; Voices</div>
      <div>Inherited voice: {inheritedVoiceLabel}</div>
    </section>
  ),
}));

const profiles: SpeakerProfile[] = [
  {
    name: 'Narrator',
    wav_count: 1,
    speed: 1,
    is_default: true,
    engine: 'xtts',
  },
  {
    name: 'Alternate',
    wav_count: 1,
    speed: 1,
    is_default: false,
    engine: 'xtts',
  },
];

const engines: TtsEngine[] = [
  {
    engine_id: 'xtts',
    display_name: 'XTTS',
    status: 'ready',
    verified: true,
    enabled: true,
    version: '1',
    local: true,
    cloud: false,
    network: false,
    languages: ['en'],
    capabilities: [],
    resource: {},
    author: '',
    homepage: '',
    settings_schema: {},
  },
];

describe('CastingStage', () => {
  const handleProjectVoiceChange = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useBookDataContext).mockReturnValue({
      actions: {
        handleProjectVoiceChange,
      },
      bookId: 'book-1',
      effectiveProjectVoice: 'Narrator',
      selectedVoice: '',
      engines,
      mergedVoices: profiles.map((profile) => ({
        id: profile.name,
        name: profile.name,
        value: profile.name,
        is_speaker: false,
      })),
      projectDefaultVoiceLabel: 'Default Speaker (Narrator)',
      projectVoiceStatus: { enabled: true, message: null },
      speakerProfiles: profiles,
      speakers: [],
    } as any);
  });

  it('renders the pinned Narrator row inside the character roster and updates the project default voice', async () => {
    render(<CastingStage />);

    const narratorRow = screen.getByLabelText('Narrator default voice');
    expect(within(narratorRow).getByText('Narrator')).toBeInTheDocument();
    expect(within(narratorRow).getByText('Default Speaker (Narrator) · 3 lines · 12 words')).toBeInTheDocument();
    // The whole row is the picker's trigger, named for the row.
    expect(within(narratorRow).getByRole('combobox')).toHaveAccessibleName('Narrator, Default Speaker (Narrator), 3 lines, 12 words');

    // The narrator is now the pinned first entry of the roster (not a separate block above it).
    const roster = screen.getByRole('region', { name: 'Character roster' });
    expect(roster).toContainElement(narratorRow);

    fireEvent.click(within(narratorRow).getByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: /Alternate/ }));
    expect(handleProjectVoiceChange).toHaveBeenCalledWith('Alternate');
  });

  it('shows the Default Speaker row as selected when the book has no stored voice of its own', () => {
    render(<CastingStage />);
    const narratorRow = screen.getByLabelText('Narrator default voice');
    expect(within(narratorRow).getByRole('combobox')).toHaveTextContent('Default Speaker (Narrator)');
  });

  it('shows the stored voice when the book has one', () => {
    vi.mocked(useBookDataContext).mockReturnValue({
      ...vi.mocked(useBookDataContext)(),
      selectedVoice: 'Alternate',
    } as any);
    render(<CastingStage />);
    const narratorRow = screen.getByLabelText('Narrator default voice');
    expect(within(narratorRow).getByRole('combobox')).toHaveTextContent('Alternate');
    // Characters without a voice of their own inherit the book's.
    expect(screen.getByText('Inherited voice: Alternate')).toBeInTheDocument();
  });

  it('shows the note with Open Engines, not the Turn it on alert, after a failed first check', () => {
    const context = vi.mocked(useBookDataContext)();
    vi.mocked(useBookDataContext).mockReturnValue({
      ...context,
      engines: [{ ...engines[0], enabled: false, status: 'unverified', first_start: { version: 1, state: 'failed', error: null } }],
      projectVoiceStatus: { profileName: 'Narrator', engineId: 'xtts', engineLabel: 'XTTS', enabled: false, message: 'XTTS is disabled. Turn it on.' },
    });
    render(<MemoryRouter><CastingStage /></MemoryRouter>);

    expect(screen.getByRole('link', { name: 'Open Engines' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/Turn it on/)).toBeNull();
  });
});
