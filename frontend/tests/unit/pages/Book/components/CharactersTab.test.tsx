/**
 * CharactersTab — "Suggest voices for this character" wiring (AI casting UI gap).
 *
 * The real character-casting surface (Book > Cast, CastingStage.tsx) renders this
 * component. These tests confirm the "Suggest voices" action opens the casting
 * modal for the right character, fetches the voice catalog via the existing
 * GET /api/voices/ endpoint, and that confirming a suggestion assigns through
 * the existing real api.updateCharacter mutation — never a new one.
 */

import React from 'react';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Speaker, SpeakerProfile, TtsEngine, VoiceMetadata } from '@/types';

const character = {
  id: 'char-1',
  project_id: 'proj-1',
  name: 'Sheriff Boone',
  speaker_profile_name: null,
  default_emotion: null,
  color: '#8b5cf6',
};

const tempCharacter = {
  id: 'char-2',
  project_id: 'proj-1',
  name: 'Chapter Extra',
  speaker_profile_name: null,
  default_emotion: null,
  color: '#8b5cf6',
  chapter_id: 'chapter-1',
};

const voiceMetadataList: VoiceMetadata[] = [
  {
    id: 'gravel-road',
    name: 'Gravel Road',
    is_untagged: false,
    description: 'A weathered, low Southern drawl.',
    attributes: { class: 'human', gender: 'masculine', age: 'senior' },
  },
];

const speakers: Speaker[] = [
  { id: 'speaker-1', name: 'Gravel Road', default_profile_name: 'Gravel Road - Default', created_at: 0, updated_at: 0 },
];

const speakerProfiles: SpeakerProfile[] = [
  {
    name: 'Gravel Road - Default',
    wav_count: 3,
    speed: 1,
    is_default: true,
    speaker_id: 'speaker-1',
    variant_name: 'Default',
    engine: 'xtts',
    preview_url: null,
    samples: [],
  } as SpeakerProfile,
];

const engines: TtsEngine[] = [
  { engine_id: 'xtts', enabled: true, status: 'ready', display_name: 'XTTS' } as TtsEngine,
];

const mockApi = {
  fetchCharacterRollup: vi.fn().mockResolvedValue({ characters: [], narrator: { line_count: 0, word_count: 0, overridden_line_count: 0 } }),
  fetchCharacters: vi.fn().mockResolvedValue([character]),
  listVoicesWithMetadata: vi.fn().mockResolvedValue(voiceMetadataList),
  createCharacter: vi.fn().mockResolvedValue({ status: 'ok', character_id: 'char-new' }),
  updateCharacter: vi.fn().mockResolvedValue({ status: 'ok' }),
  deleteCharacter: vi.fn().mockResolvedValue({ status: 'ok' }),
  promoteCharacter: vi.fn().mockResolvedValue({ status: 'ok' }),
  castVoices: vi.fn().mockResolvedValue({
    contract_version: '1.0',
    character: 'Sheriff Boone',
    recommendations: [{ voice_id: 'gravel-road', score: 0.85, reason: 'class matches (human); gender matches (masculine)' }],
    needs_input: false,
  }),
};

const emitToastMock = vi.fn();
vi.mock('@/utils/toast', () => ({ emitToast: (...args: unknown[]) => emitToastMock(...args), TOAST_UNDO_MS: 10000 }));

vi.mock('@/api', () => ({ api: mockApi }));

// Each cast row is one button that opens the voice picker; its name starts with the character.
const findRow = (name: string) => screen.findByRole('combobox', { name: new RegExp(`^${name},`) });
const queryRow = (name: string) => screen.queryByRole('combobox', { name: new RegExp(`^${name},`) });
async function pickAction(name: string, action: string) {
  fireEvent.click(await screen.findByRole('button', { name: `More actions for ${name}` }));
  fireEvent.click(await screen.findByRole('button', { name: action }));
}

describe('CharactersTab — Suggest voices action', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApi.fetchCharacters.mockResolvedValue([character]);
    mockApi.fetchCharacterRollup.mockResolvedValue({ characters: [], narrator: { line_count: 0, word_count: 0, overridden_line_count: 0 } });
    mockApi.listVoicesWithMetadata.mockResolvedValue(voiceMetadataList);
    mockApi.createCharacter.mockResolvedValue({ status: 'ok', character_id: 'char-new' });
    mockApi.updateCharacter.mockResolvedValue({ status: 'ok' });
    mockApi.deleteCharacter.mockResolvedValue({ status: 'ok' });
    mockApi.promoteCharacter.mockResolvedValue({ status: 'ok' });
    mockApi.castVoices.mockResolvedValue({
      contract_version: '1.0',
      character: 'Sheriff Boone',
      recommendations: [{ voice_id: 'gravel-road', score: 0.85, reason: 'class matches (human); gender matches (masculine)' }],
      needs_input: false,
    });
  });

  it('opens the casting modal for the clicked character and calls api.castVoices with its brief + the voice catalog', async () => {
    const { CharactersTab } = await import('@/pages/Book/components/CharactersTab');

    render(
      <CharactersTab
        projectId="proj-1"
        speakers={speakers}
        speakerProfiles={speakerProfiles}
        engines={engines}
      />
    );

    await findRow('Sheriff Boone');
    await pickAction('Sheriff Boone', 'Suggest voices');

    await waitFor(() => {
      expect(mockApi.castVoices).toHaveBeenCalledWith(
        expect.objectContaining({
          character: { name: 'Sheriff Boone' },
          catalog: [expect.objectContaining({ voice_id: 'gravel-road' })],
        })
      );
    });

    expect(await screen.findByText('85% match')).toBeInTheDocument();
  });

  it('confirming a suggestion assigns through the existing real api.updateCharacter mutation', async () => {
    const { CharactersTab } = await import('@/pages/Book/components/CharactersTab');

    render(
      <CharactersTab
        projectId="proj-1"
        speakers={speakers}
        speakerProfiles={speakerProfiles}
        engines={engines}
      />
    );

    await pickAction('Sheriff Boone', 'Suggest voices');
    await waitFor(() => screen.getByRole('dialog'));
    await waitFor(() => {
      expect(within(screen.getByRole('dialog')).getByText('Gravel Road')).toBeInTheDocument();
    });

    // No assignment call from opening the modal / fetching suggestions alone.
    expect(mockApi.updateCharacter).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /use this voice/i }));

    await waitFor(() => {
      expect(mockApi.updateCharacter).toHaveBeenCalledWith('char-1', undefined, 'Gravel Road - Default');
    });
  });

  it('the tab root has no entry animation of its own; the shared route transition is the only one (U14)', async () => {
    const { CharactersTab } = await import('@/pages/Book/components/CharactersTab');
    const { container } = render(
      <CharactersTab projectId="proj-1" speakers={speakers} speakerProfiles={speakerProfiles} engines={engines} />
    );
    await findRow('Sheriff Boone');
    expect(container.querySelector('.animate-in')).toBeNull();
  });

  it('Rename opens an input labelled with the character name', async () => {
    const { CharactersTab } = await import('@/pages/Book/components/CharactersTab');

    render(
      <CharactersTab
        projectId="proj-1"
        speakers={speakers}
        speakerProfiles={speakerProfiles}
        engines={engines}
      />
    );

    await pickAction('Sheriff Boone', 'Rename');
    expect(await screen.findByLabelText('Character name: Sheriff Boone')).toHaveValue('Sheriff Boone');
  });

  it('Escape cancels a rename without saving it', async () => {
    const { CharactersTab } = await import('@/pages/Book/components/CharactersTab');
    render(<CharactersTab projectId="proj-1" speakers={speakers} speakerProfiles={speakerProfiles} engines={engines} />);

    await pickAction('Sheriff Boone', 'Rename');
    const input = await screen.findByLabelText('Character name: Sheriff Boone');
    fireEvent.change(input, { target: { value: 'Deputy Boone' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    fireEvent.blur(input);

    expect(await findRow('Sheriff Boone')).toBeInTheDocument();
    expect(mockApi.updateCharacter).not.toHaveBeenCalled();
  });

  it('ending a rename with Enter or Escape puts focus back on the row', async () => {
    const { CharactersTab } = await import('@/pages/Book/components/CharactersTab');
    render(<CharactersTab projectId="proj-1" speakers={speakers} speakerProfiles={speakerProfiles} engines={engines} />);

    await pickAction('Sheriff Boone', 'Rename');
    const cancelled = await screen.findByLabelText('Character name: Sheriff Boone');
    cancelled.focus();
    fireEvent.keyDown(cancelled, { key: 'Escape' });
    await waitFor(() => expect(queryRow('Sheriff Boone')).toHaveFocus());

    await pickAction('Sheriff Boone', 'Rename');
    const saved = await screen.findByLabelText('Character name: Sheriff Boone');
    saved.focus();
    fireEvent.change(saved, { target: { value: 'Deputy Boone' } });
    fireEvent.keyDown(saved, { key: 'Enter' });
    await waitFor(() => expect(queryRow('Deputy Boone')).toHaveFocus());
    expect(mockApi.updateCharacter).toHaveBeenCalledWith('char-1', 'Deputy Boone');
  });

  it('shows a toast when adding a character fails', async () => {
    mockApi.createCharacter.mockRejectedValueOnce(new Error('create failed'));
    const { CharactersTab } = await import('@/pages/Book/components/CharactersTab');

    render(
      <CharactersTab
        projectId="proj-1"
        speakers={speakers}
        speakerProfiles={speakerProfiles}
        engines={engines}
      />
    );

    await findRow('Sheriff Boone');

    fireEvent.change(screen.getByPlaceholderText('e.g. Wizard, Captain...'), { target: { value: 'New Guy' } });
    fireEvent.click(await screen.findByTitle('Create Character'));

    await waitFor(() => expect(emitToastMock).toHaveBeenCalled());
  });

  it('shows a toast and reverts the optimistic update when renaming a character fails', async () => {
    mockApi.updateCharacter.mockRejectedValueOnce(new Error('rename failed'));
    const { CharactersTab } = await import('@/pages/Book/components/CharactersTab');

    render(
      <CharactersTab
        projectId="proj-1"
        speakers={speakers}
        speakerProfiles={speakerProfiles}
        engines={engines}
      />
    );

    await pickAction('Sheriff Boone', 'Rename');
    const input = await screen.findByLabelText('Character name: Sheriff Boone');
    fireEvent.change(input, { target: { value: 'Deputy Boone' } });
    fireEvent.blur(input);

    await waitFor(() => expect(emitToastMock).toHaveBeenCalled());
    expect(mockApi.updateCharacter).toHaveBeenCalledWith('char-1', 'Deputy Boone');
    // Reverted: loadCharacters() re-fetches and the original name reappears.
    expect(await findRow('Sheriff Boone')).toBeInTheDocument();
    expect(queryRow('Deputy Boone')).not.toBeInTheDocument();
  });

  it('shows an undo toast immediately on delete, then defers the actual delete', async () => {
    const { CharactersTab } = await import('@/pages/Book/components/CharactersTab');
    vi.useFakeTimers({ shouldAdvanceTime: true });

    render(
      <CharactersTab
        projectId="proj-1"
        speakers={speakers}
        speakerProfiles={speakerProfiles}
        engines={engines}
      />
    );

    await pickAction('Sheriff Boone', 'Delete character');

    // The delete toast (with an Undo action) fires at once, the row hides, and
    // the actual api.deleteCharacter call is deferred.
    await waitFor(() => expect(emitToastMock).toHaveBeenCalledWith(
      expect.stringContaining('Deleted'),
      expect.objectContaining({ label: 'Undo', onClick: expect.any(Function) })
    ));
    expect(queryRow('Sheriff Boone')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // Still not sent at 9 s; sent once the 10 s window ends.
    await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
    expect(mockApi.deleteCharacter).not.toHaveBeenCalled();
    expect(queryRow('Sheriff Boone')).not.toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(mockApi.deleteCharacter).toHaveBeenCalledWith('char-1');

    vi.useRealTimers();
  });

  it('clicking Undo cancels the deferred delete — the character is never removed', async () => {
    const { CharactersTab } = await import('@/pages/Book/components/CharactersTab');
    vi.useFakeTimers();

    render(
      <CharactersTab
        projectId="proj-1"
        speakers={speakers}
        speakerProfiles={speakerProfiles}
        engines={engines}
      />
    );

    await vi.waitFor(() => expect(queryRow('Sheriff Boone')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Sheriff Boone' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    fireEvent.click(screen.getByRole('button', { name: 'Delete character' }));

    await vi.waitFor(() => expect(emitToastMock).toHaveBeenCalled());
    const [, action] = emitToastMock.mock.calls[emitToastMock.mock.calls.length - 1];
    // Undo late in the window, not at once, so the window really is 10 s.
    await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
    act(() => { action.onClick(); });

    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });

    expect(mockApi.deleteCharacter).not.toHaveBeenCalled();
    expect(queryRow('Sheriff Boone')).toBeInTheDocument();

    vi.useRealTimers();
  });

  it('lets the deferred delete commit if Undo is never clicked, and shows a failure toast if it fails', async () => {
    mockApi.deleteCharacter.mockRejectedValueOnce(new Error('delete failed'));
    const { CharactersTab } = await import('@/pages/Book/components/CharactersTab');
    vi.useFakeTimers();

    render(
      <CharactersTab
        projectId="proj-1"
        speakers={speakers}
        speakerProfiles={speakerProfiles}
        engines={engines}
      />
    );

    await vi.waitFor(() => expect(queryRow('Sheriff Boone')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Sheriff Boone' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    fireEvent.click(screen.getByRole('button', { name: 'Delete character' }));

    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });

    expect(mockApi.deleteCharacter).toHaveBeenCalledWith('char-1');
    expect(emitToastMock).toHaveBeenCalledWith("Couldn't delete \"Sheriff Boone\"", expect.objectContaining({ label: 'Try again' }), expect.objectContaining({ tone: 'error' }));
    expect(queryRow('Sheriff Boone')).toBeInTheDocument();

    vi.useRealTimers();
  });

  it('renders a Promote action only for chapter-scoped temp characters, and promotes via api.promoteCharacter', async () => {
    mockApi.fetchCharacters.mockResolvedValue([character, tempCharacter]);
    const { CharactersTab } = await import('@/pages/Book/components/CharactersTab');

    render(
      <CharactersTab
        projectId="proj-1"
        speakers={speakers}
        speakerProfiles={speakerProfiles}
        engines={engines}
      />
    );

    // The temp character's row carries a Temp capsule; only its menu offers Promote.
    expect(await findRow('Chapter Extra')).toHaveAccessibleName(/, Temp$/);
    fireEvent.click(await screen.findByRole('button', { name: 'More actions for Sheriff Boone' }));
    expect(await screen.findByRole('button', { name: 'Delete character' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Promote to book cast' })).not.toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });

    await pickAction('Chapter Extra', 'Promote to book cast');

    await waitFor(() => expect(mockApi.promoteCharacter).toHaveBeenCalledWith('char-2'));
  });
});


describe('CharactersTab — per-book counts', () => {
  it('refreshes the counts after a character is deleted', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockApi.fetchCharacters.mockResolvedValue([character]);
    mockApi.fetchCharacterRollup.mockResolvedValueOnce({
      characters: [{ character_id: 'char-1', line_count: 3, word_count: 9, overridden_line_count: 0, voice_source: 'chapter' }],
      narrator: { line_count: 5, word_count: 60, overridden_line_count: 0, voice_source: 'book' },
    });
    const { CharactersTab } = await import('@/pages/Book/components/CharactersTab');
    render(<CharactersTab projectId="proj-1" speakers={speakers} speakerProfiles={speakerProfiles} engines={engines} />);
    expect(await screen.findByText('Chapter voice · 3 lines')).toBeInTheDocument();
    const callsBefore = mockApi.fetchCharacterRollup.mock.calls.length;

    await pickAction('Sheriff Boone', 'Delete character');
    await vi.advanceTimersByTimeAsync(11000);

    await waitFor(() => expect(mockApi.deleteCharacter).toHaveBeenCalledWith('char-1'));
    await waitFor(() => expect(mockApi.fetchCharacterRollup.mock.calls.length).toBeGreaterThan(callsBefore));
    vi.useRealTimers();
  });
});


describe('CharactersTab: cast rows', () => {
  const rollupRow = (id: string, lines: number, chapters: number[], extra: Record<string, unknown> = {}) => ({
    character_id: id, line_count: lines, word_count: lines * 4, overridden_line_count: 0, voice_source: 'book', chapters, ...extra,
  });

  it('names the real voice, counts lines, lists chapters and says where the voice comes from', async () => {
    const own = { ...character, id: 'char-3', name: 'Mira', speaker_profile_name: 'Gravel Road - Default' };
    mockApi.fetchCharacters.mockResolvedValue([character, own, tempCharacter]);
    mockApi.fetchCharacterRollup.mockResolvedValue({
      characters: [
        rollupRow('char-1', 212, [1, 2, 3, 4, 5, 6, 7, 8, 9]),
        rollupRow('char-3', 148, [2, 4, 7], { voice_source: 'character' }),
        rollupRow('char-2', 6, [5]),
      ],
      narrator: { line_count: 0, word_count: 0, overridden_line_count: 0 },
    });
    const { CharactersTab } = await import('@/pages/Book/components/CharactersTab');
    render(<CharactersTab projectId="proj-1" speakers={speakers} speakerProfiles={speakerProfiles} engines={engines} inheritedVoiceLabel="Marcus" />);

    expect(await screen.findByText('Marcus · 212 lines · Ch 1 to 9')).toBeInTheDocument();
    expect(await screen.findByText('Gravel Road · 148 lines · Ch 2, 4, 7')).toBeInTheDocument();
    expect(await screen.findByText('Marcus · 6 lines · Ch 5 only')).toBeInTheDocument();
    expect(await findRow('Sheriff Boone')).toHaveAccessibleName('Sheriff Boone, Marcus, 212 lines, Ch 1 to 9, Inherited');
    expect(await findRow('Mira')).toHaveAccessibleName('Mira, Gravel Road, 148 lines, Ch 2, 4, 7, Own voice');
    expect(await findRow('Chapter Extra')).toHaveAccessibleName('Chapter Extra, Marcus, 6 lines, Ch 5 only, Temp');
    expect(screen.queryByRole('combobox', { name: 'Speaker' })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Speaker: Unassigned (Default Speaker)' })).toBeInTheDocument();
  });

  it('sorts rows by line count, most first, and marks a character with no lines', async () => {
    const lead = { ...character, id: 'char-9', name: 'Lead' };
    mockApi.fetchCharacters.mockResolvedValue([character, lead]);
    mockApi.fetchCharacterRollup.mockResolvedValue({
      characters: [rollupRow('char-1', 0, []), rollupRow('char-9', 40, [1])],
      narrator: { line_count: 0, word_count: 0, overridden_line_count: 0 },
    });
    const { CharactersTab } = await import('@/pages/Book/components/CharactersTab');
    render(<CharactersTab projectId="proj-1" speakers={speakers} speakerProfiles={speakerProfiles} engines={engines} />);

    expect(await screen.findByText('Book default · No lines yet')).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Characters' });
    const names = within(list).getAllByRole('combobox').map((node) => node.getAttribute('aria-label')?.split(',')[0]);
    expect(names).toEqual(['Lead', 'Sheriff Boone']);
  });

  it('tapping a row opens the shared picker and choosing a voice assigns it', async () => {
    mockApi.fetchCharacters.mockResolvedValue([character]);
    const { CharactersTab } = await import('@/pages/Book/components/CharactersTab');
    render(<CharactersTab projectId="proj-1" speakers={speakers} speakerProfiles={speakerProfiles} engines={engines} />);

    fireEvent.click(await findRow('Sheriff Boone'));
    fireEvent.click(await screen.findByRole('option', { name: /^Gravel Road/ }));

    await waitFor(() => expect(mockApi.updateCharacter).toHaveBeenCalledWith('char-1', undefined, 'Gravel Road - Default'));
    expect(await findRow('Sheriff Boone')).toHaveAccessibleName(/, Own voice$/);
  });

  it('notes lines that carry a one-line override', async () => {
    mockApi.fetchCharacters.mockResolvedValue([character]);
    mockApi.fetchCharacterRollup.mockResolvedValue({
      characters: [rollupRow('char-1', 10, [4], { overridden_line_count: 3 })],
      narrator: { line_count: 0, word_count: 0, overridden_line_count: 0 },
    });
    const { CharactersTab } = await import('@/pages/Book/components/CharactersTab');
    render(<CharactersTab projectId="proj-1" speakers={speakers} speakerProfiles={speakerProfiles} engines={engines} />);
    expect(await screen.findByText('3 lines use a one-line voice override.')).toBeInTheDocument();
  });
});

describe('formatChapterRange', () => {
  it('reads as one chapter, a run, a short list, or the first four and a count', async () => {
    const { formatChapterRange } = await import('@/utils/chapterRange');
    expect(formatChapterRange([])).toBe('');
    expect(formatChapterRange([5])).toBe('Ch 5 only');
    expect(formatChapterRange([1, 2, 3])).toBe('Ch 1 to 3');
    expect(formatChapterRange([2, 4, 7])).toBe('Ch 2, 4, 7');
    expect(formatChapterRange([1, 3, 5, 7, 9, 11])).toBe('Ch 1, 3, 5, 7 and 2 more');
  });
});
