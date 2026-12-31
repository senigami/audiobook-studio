import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AddVoiceSheet } from '@/pages/Book/studio/AddVoiceSheet';
import type { Character, Speaker, SpeakerProfile, TtsEngine } from '@/types';

const fetchEngineVoices = vi.fn();
vi.mock('@/api', () => ({ api: { fetchEngineVoices: (...args: unknown[]) => fetchEngineVoices(...args) } }));

afterEach(() => fetchEngineVoices.mockReset());

const CHAPTER = 'ch-3';
const chars = [
  { id: 'dov', name: 'Dov', speaker_profile_name: 'Marcus Reed', chapter_id: null },
  { id: 'maren', name: 'Maren', speaker_profile_name: 'Elena Marsh', chapter_id: CHAPTER },
  { id: 'guard', name: 'Guard', speaker_profile_name: 'Elena Marsh', chapter_id: 'ch-9' },
] as Character[];
const speakers = [{ id: 'sp-1', name: 'Elena Marsh', default_profile_name: 'Elena Marsh' }] as Speaker[];
const profiles = [{ name: 'Elena Marsh', speaker_id: 'sp-1', variant_name: null, engine: 'xtts', preview_url: null }] as SpeakerProfile[];
const engines = [
  { engine_id: 'xtts', display_name: 'XTTS', status: 'ready', enabled: true } as TtsEngine,
  { engine_id: 'elevenlabs', display_name: 'ElevenLabs', status: 'ready', enabled: true, behavior: { features: ['stock_voices'] } } as unknown as TtsEngine,
];

function renderSheet(mode: 'cast' | 'narrator' = 'cast', inChapterIds?: ReadonlySet<string>) {
  const handlers = { onPickCharacter: vi.fn(), onPromote: vi.fn(), onCreate: vi.fn(), onPickNarratorVoice: vi.fn(), onClose: vi.fn() };
  fetchEngineVoices.mockResolvedValue({ engine_id: 'elevenlabs', voices: [{ id: 'v-rachel', name: 'Rachel', preview_url: null }] });
  render(
    <AddVoiceSheet
      mode={mode}
      anchor={{ top: 10, left: 10, bottom: 30 }}
      characters={chars}
      inChapterIds={inChapterIds}
      currentChapterId={CHAPTER}
      chapterNumberById={new Map([[CHAPTER, 3], ['ch-9', 9]])}
      speakers={speakers}
      speakerProfiles={profiles}
      engines={engines}
      {...handlers}
    />,
  );
  return handlers;
}

const search = () => screen.getByRole('combobox');

describe('AddVoiceSheet', () => {
  it('opens with the search focused and lists book characters, other chapters’ characters, then library and stock voices', async () => {
    renderSheet();
    expect(search()).toHaveFocus();
    await screen.findByText('Rachel');
    expect(fetchEngineVoices).toHaveBeenCalledWith('elevenlabs');
    expect(fetchEngineVoices).toHaveBeenCalledTimes(1);
    const options = screen.getAllByRole('option').map((o) => o.querySelector('.add-voice-sheet__name')?.textContent);
    expect(options).toEqual(['Dov', 'Guard', 'Elena Marsh', 'Rachel']);
    expect(screen.getByText('In this book')).toBeInTheDocument();
    expect(screen.getByText('From other chapters')).toBeInTheDocument();
    expect(screen.getByText('Library')).toBeInTheDocument();
    expect(screen.getByText('Ch 9 only')).toBeInTheDocument();
    // This chapter's own characters are already in the cast list.
    expect(screen.queryByText('Maren')).toBeNull();
  });

  it('typing filters the sections; Return picks the highlighted book character', async () => {
    const h = renderSheet();
    await screen.findByText('Rachel');
    fireEvent.change(search(), { target: { value: 'dov' } });
    expect(await screen.findAllByRole('option')).toHaveLength(1);
    fireEvent.keyDown(search(), { key: 'Enter' });
    expect(h.onPickCharacter).toHaveBeenCalledWith(chars[0]);
  });

  it('arrow keys move the highlight (aria-activedescendant); picking another chapter’s character promotes it', async () => {
    const h = renderSheet();
    await screen.findByText('Rachel');
    fireEvent.keyDown(search(), { key: 'ArrowDown' });
    const active = search().getAttribute('aria-activedescendant');
    expect(document.getElementById(active!)).toHaveTextContent('Guard');
    expect(document.getElementById(active!)).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(search(), { key: 'Enter' });
    expect(h.onPromote).toHaveBeenCalledWith(chars[2]);
  });

  it('a library voice asks for a name and scope (Whole book by default), then Add to cast creates it', async () => {
    const h = renderSheet();
    await screen.findByText('Rachel');
    fireEvent.click(screen.getByText('Rachel'));
    const name = await screen.findByLabelText('Name');
    expect(name).toHaveValue('Rachel');
    expect(name).toHaveFocus();
    expect(screen.getByLabelText('Whole book')).toBeChecked();
    fireEvent.change(name, { target: { value: 'Innkeeper' } });
    fireEvent.click(await screen.findByLabelText('This chapter only'));
    fireEvent.click(await screen.findByTestId('add-to-cast'));
    expect(h.onCreate).toHaveBeenCalledWith({
      name: 'Innkeeper',
      scope: 'chapter',
      voice: { kind: 'stock', engineId: 'elevenlabs', voiceId: 'v-rachel', name: 'Rachel', engineLabel: 'ElevenLabs', previewUrl: null },
    });
  });

  it('Copy voice only starts a new character with that voice; Esc steps back, then closes', async () => {
    const h = renderSheet();
    await screen.findByText('Rachel');
    const guardRow = screen.getByText('Guard').closest('.add-voice-sheet__row') as HTMLElement;
    fireEvent.click(within(guardRow).getByRole('button', { name: 'Copy voice only' }));
    expect(await screen.findByLabelText('Name')).toHaveValue('');
    expect(screen.getByText('Elena Marsh')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Escape' });
    expect(search()).toBeInTheDocument();
    expect(h.onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(search(), { key: 'Escape' });
    expect(h.onClose).toHaveBeenCalledTimes(1);
  });

  it('narrator mode offers Book default and voices, never characters, and picks without a name step', async () => {
    const h = renderSheet('narrator');
    await screen.findByText('Rachel');
    expect(screen.queryByText('Dov')).toBeNull();
    fireEvent.keyDown(search(), { key: 'Enter' });
    expect(h.onPickNarratorVoice).toHaveBeenCalledWith(null);
    fireEvent.click(screen.getByText('Elena Marsh'));
    await waitFor(() => expect(h.onPickNarratorVoice).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'library', profileName: 'Elena Marsh' })));
    expect(screen.queryByLabelText('Name')).toBeNull();
  });

  it('does not offer a book character who is already in this chapter', async () => {
    renderSheet('cast', new Set(['dov']));
    await screen.findByText('Rachel');
    expect(screen.queryByText('Dov')).toBeNull();
    expect(screen.queryByText('In this book')).toBeNull();
  });

  it('lists the first 20 library voices, then Show all voices; typing searches every voice', async () => {
    fetchEngineVoices.mockResolvedValue({
      engine_id: 'elevenlabs',
      voices: Array.from({ length: 24 }, (_, i) => ({ id: `v${i}`, name: `Stock ${String(i + 1).padStart(2, '0')}`, preview_url: null })),
    });
    const handlers = { onPickCharacter: vi.fn(), onPromote: vi.fn(), onCreate: vi.fn(), onPickNarratorVoice: vi.fn(), onClose: vi.fn() };
    render(
      <AddVoiceSheet mode="narrator" anchor={null} characters={[]} currentChapterId={CHAPTER} chapterNumberById={new Map()}
        speakers={speakers} speakerProfiles={profiles} engines={engines} {...handlers} />,
    );
    const showAll = await screen.findByRole('button', { name: 'Show all voices (25)' });
    // The book default row plus 20 library rows.
    expect(screen.getAllByRole('option')).toHaveLength(21);
    expect(screen.queryByText('Stock 24')).toBeNull();

    fireEvent.change(search(), { target: { value: 'Stock 24' } });
    expect(await screen.findByText('Stock 24')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Show all voices/ })).toBeNull();

    fireEvent.change(search(), { target: { value: '' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Show all voices (25)' }));
    expect(await screen.findAllByRole('option')).toHaveLength(26);
    expect(showAll).not.toBeInTheDocument();
  });

  it('choosing the Narrator voice lists voices this chapter and this book already use first, saying who uses them', async () => {
    fetchEngineVoices.mockResolvedValue({ engine_id: 'elevenlabs', voices: [{ id: 'v-rachel', name: 'Rachel', preview_url: null }] });
    const threeSpeakers = [
      ...speakers,
      { id: 'sp-2', name: 'Marcus Reed', default_profile_name: 'Marcus Reed' },
      { id: 'sp-3', name: 'Solo', default_profile_name: 'Solo' },
    ] as Speaker[];
    const threeProfiles = [
      ...profiles,
      { name: 'Marcus Reed', speaker_id: 'sp-2', variant_name: null, engine: 'xtts', preview_url: null },
      { name: 'Solo', speaker_id: 'sp-3', variant_name: null, engine: 'xtts', preview_url: null },
    ] as SpeakerProfile[];
    const handlers = { onPickCharacter: vi.fn(), onPromote: vi.fn(), onCreate: vi.fn(), onPickNarratorVoice: vi.fn(), onClose: vi.fn() };
    render(
      <AddVoiceSheet mode="narrator" anchor={null} characters={chars} currentChapterId={CHAPTER} chapterNumberById={new Map()}
        speakers={threeSpeakers} speakerProfiles={threeProfiles} engines={engines} {...handlers} />,
    );
    await screen.findByText('Rachel');
    const sections = Array.from(document.querySelectorAll('.add-voice-sheet__section')).map((node) => node.textContent);
    expect(sections).toEqual(['Narrator', 'In this chapter', 'In this book', 'Library']);
    const rows = screen.getAllByRole('option').map((o) => [o.querySelector('.add-voice-sheet__name')?.textContent, o.querySelector('.add-voice-sheet__sub')?.textContent]);
    expect(rows).toEqual([
      ['Book default', 'Use the project voice'],
      ['Elena Marsh', 'Used by Maren'],
      ['Marcus Reed', 'Used by Dov'],
      ['Solo', 'XTTS'],
      ['Rachel', 'ElevenLabs'],
    ]);
  });
});


describe('AddVoiceSheet with a stored default that no longer exists', () => {
  it('offers the variant that does exist', () => {
    const onPickNarratorVoice = vi.fn();
    fetchEngineVoices.mockResolvedValue({ voices: [] });
    render(
      <AddVoiceSheet
        mode="narrator"
        anchor={{ top: 10, left: 10, bottom: 30 }}
        characters={[]}
        currentChapterId={CHAPTER}
        chapterNumberById={new Map()}
        speakers={[{ id: 'sp-9', name: 'Male', default_profile_name: 'Male' } as Speaker]}
        speakerProfiles={[{ name: 'Male - Young', speaker_id: 'sp-9', variant_name: 'Young', engine: 'xtts', preview_url: null } as SpeakerProfile]}
        engines={engines}
        onPickCharacter={vi.fn()}
        onPromote={vi.fn()}
        onCreate={vi.fn()}
        onPickNarratorVoice={onPickNarratorVoice}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText('Male'));
    expect(onPickNarratorVoice).toHaveBeenCalledWith(expect.objectContaining({ profileName: 'Male - Young' }));
  });
});
