import { fireEvent, render, screen, within } from '@testing-library/react';
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CastPalette } from '@/pages/Book/studio/CastPalette';
import { resetPlayerBusForTests, getSnapshot } from '@/store/playerBus';
import type { BrushSize, CastToolKind } from '@/pages/ChapterEditor/castBrush';
import type { Character, ScriptSpan, Speaker, SpeakerProfile, TtsEngine } from '@/types';

afterEach(() => {
  resetPlayerBusForTests();
});

const engines: TtsEngine[] = [
  { engine_id: 'xtts', display_name: 'XTTS', status: 'ready', verified: true, enabled: true } as TtsEngine,
];

const speakers: Speaker[] = [
  { id: 'sp-marcus', name: 'Marcus Reed', default_profile_name: 'Marcus Reed' } as Speaker,
  { id: 'sp-elena', name: 'Elena Marsh', default_profile_name: 'Elena Marsh' } as Speaker,
];

const profiles: SpeakerProfile[] = [
  { name: 'Marcus Reed', speaker_id: 'sp-marcus', variant_name: null, engine: 'xtts', preview_url: '/preview/marcus.mp3' } as SpeakerProfile,
  { name: 'Marcus Reed - Whisper', speaker_id: 'sp-marcus', variant_name: 'Whisper', engine: 'xtts', preview_url: null } as SpeakerProfile,
  { name: 'Marcus Reed - Commanding', speaker_id: 'sp-marcus', variant_name: 'Commanding', engine: 'xtts', preview_url: null } as SpeakerProfile,
  { name: 'Elena Marsh', speaker_id: 'sp-elena', variant_name: null, engine: 'xtts', preview_url: null } as SpeakerProfile,
];

const CHAPTER = 'ch-1';
const marcus = { id: 'marcus', project_id: 'b', name: 'Marcus', speaker_profile_name: 'Marcus Reed', default_emotion: null, color: '#7F77DD', chapter_id: null } as Character;
const maren = { id: 'maren', project_id: 'b', name: 'Maren', speaker_profile_name: 'Elena Marsh', default_emotion: null, color: '#D85A30', chapter_id: CHAPTER } as Character;
const dov = { id: 'dov', project_id: 'b', name: 'Dov', speaker_profile_name: null, default_emotion: null, color: '#1D9E75', chapter_id: null } as Character;
const guard = { id: 'guard', project_id: 'b', name: 'Guard', speaker_profile_name: null, default_emotion: null, color: '#888888', chapter_id: 'ch-9' } as Character;

function span(id: string, characterId: string | null, extra: Partial<ScriptSpan> = {}): ScriptSpan {
  return { id, order_index: 0, text: id, sanitized_text: id, character_id: characterId, speaker_profile_name: null, status: 'draft', audio_file_path: null, audio_generated_at: null, char_count: 1, sanitized_char_count: 1, ...extra };
}

const spans = [
  span('a', null),
  span('b', null),
  span('c', 'marcus'),
  span('d', null, { performance_data: { kind: 'stage_direction', rendering: {} } }),
];

const shell: { selected: string | null; profile: string | null; tool: CastToolKind; brush: BrushSize } = { selected: null, profile: null, tool: 'select', brush: 'sentence' };

function Harness(props: Partial<React.ComponentProps<typeof CastPalette>>) {
  const [selected, setSelected] = useState<string | null>(null);
  const [profile, setProfile] = useState<string | null>(null);
  const [tool, setTool] = useState<CastToolKind>('select');
  const [brush, setBrush] = useState<BrushSize>('sentence');
  shell.selected = selected;
  shell.profile = profile;
  shell.tool = tool;
  shell.brush = brush;
  return (
    <CastPalette
      characters={[marcus, maren, dov, guard]}
      segments={[]}
      spans={spans}
      speakers={speakers}
      speakerProfiles={profiles}
      engines={engines}
      selectedCharacterId={selected}
      setSelectedCharacterId={setSelected}
      selectedProfileName={profile}
      setSelectedProfileName={setProfile}
      onUpdateCharacterColor={vi.fn()}
      currentChapterId={CHAPTER}
      tool={tool}
      onToolChange={setTool}
      brushSize={brush}
      onBrushSizeChange={setBrush}
      onMatchVoiceChange={vi.fn()}
      chapterDefaultVoiceName="Dark Fantasy"
      {...props}
    />
  );
}

const rowButton = (testId: string) => within(screen.getByTestId(testId)).getAllByRole('button').find((b) => b.classList.contains('cast-row__main'))!;

describe('Cast inspector list', () => {
  it('lists Narrator first, then this chapter’s cast with voice subtitle and line count; quiet extras below', () => {
    render(<Harness />);
    const list = screen.getByRole('list', { name: 'Cast' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows[0]).toHaveAttribute('data-testid', 'cast-row-narrator');
    // Narrator reads the two unassigned lines; the stage direction is not counted.
    expect(within(rows[0]).getByLabelText('2 lines read by the narrator')).toHaveTextContent('2');
    expect(within(rows[0]).getByText(/Book default · Dark Fantasy/)).toBeInTheDocument();
    expect(rows[1]).toHaveAttribute('data-testid', 'cast-row-marcus');
    expect(within(rows[1]).getByText('Marcus Reed')).toBeInTheDocument();
    expect(within(rows[1]).getByLabelText('1 line assigned')).toBeInTheDocument();
    // A chapter-only character carries a small tag.
    expect(within(screen.getByTestId('cast-row-maren')).getByText('This chapter')).toBeInTheDocument();
    // Book cast not heard here sits behind "Also in this book"; another chapter's temp never shows.
    expect(screen.getByText('Also in this book (1)')).toBeInTheDocument();
    expect(screen.queryByText('Guard')).toBeNull();
  });

  it('says Chapter voice on the narrator row when the chapter has its own voice', () => {
    render(<Harness localVoice="Bella" />);
    const row = screen.getByTestId('cast-row-narrator');
    expect(within(row).getByText(/Chapter voice/)).toBeInTheDocument();
    expect(within(row).queryByText(/Book default/)).toBeNull();
  });

  it('keeps one cast tab stop and reaches row actions with arrows', async () => {
    render(<Harness />);
    const list = screen.getByRole('list', { name: 'Cast' });
    expect(within(list).getAllByRole('button').filter((b) => b.tabIndex === 0 && !b.hasAttribute('disabled'))).toHaveLength(1);
    const main = rowButton('cast-row-marcus');
    main.focus();
    fireEvent.keyDown(main, { key: 'ArrowRight' });
    expect(await screen.findByRole('button', { name: "Change Marcus's color" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(await screen.findByRole('button', { name: 'Play Marcus preview' })).toHaveFocus();
  });

  it('reaches the Narrator preview with an arrow from its row', async () => {
    render(<Harness chapterDefaultVoiceName="Marcus Reed" narratorPreviewUrl="/preview/marcus.mp3" />);
    const main = rowButton('cast-row-narrator');
    main.focus();
    fireEvent.keyDown(main, { key: 'ArrowRight' });
    expect(await screen.findByRole('button', { name: 'Play Narrator preview' })).toHaveFocus();
  });

  it('clicking a row arms the brush (Voice tool) and clicking again disarms it', () => {
    render(<Harness />);
    fireEvent.click(rowButton('cast-row-marcus'));
    expect(shell.selected).toBe('marcus');
    expect(shell.profile).toBe('Marcus Reed');
    expect(shell.tool).toBe('voice');
    expect(rowButton('cast-row-marcus')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(rowButton('cast-row-marcus'));
    expect(shell.selected).toBeNull();
    expect(shell.tool).toBe('select');
  });

  it('the Narrator row arms the narrator brush', () => {
    render(<Harness />);
    fireEvent.click(rowButton('cast-row-narrator'));
    expect(shell.selected).toBe('CLEAR_ASSIGNMENT');
    expect(shell.tool).toBe('voice');
  });

  it('the variation switch offers the voice’s own variants by name and sets the voice for the next paint', async () => {
    render(<Harness />);
    fireEvent.click(rowButton('cast-row-marcus'));
    const variation = await screen.findByTestId('variation-switch');
    const names = within(variation).getAllByRole('radio').map((radio) => radio.textContent);
    // The voice's real variants, default first; no stock Natural/Whisper/Urgent set.
    expect(names).toEqual(['Default', 'Whisper', 'Commanding']);
    expect(within(variation).getByRole('radio', { name: 'Default' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(variation).getByRole('radio', { name: 'Commanding' }));
    expect(shell.selected).toBe('marcus');
    expect(shell.profile).toBe('Marcus Reed - Commanding');
    expect(within(screen.getByTestId('variation-switch')).getByRole('radio', { name: 'Commanding' })).toHaveAttribute('aria-checked', 'true');
  });

  it('hides the variation switch when the voice has only one variant', () => {
    render(<Harness />);
    fireEvent.click(rowButton('cast-row-maren'));
    expect(shell.selected).toBe('maren');
    expect(screen.queryByTestId('variation-switch')).toBeNull();
  });

  it('a voice with more than three variants offers them in a pop-up menu', async () => {
    const extra = [
      { name: 'Marcus Reed - Urgent', speaker_id: 'sp-marcus', variant_name: 'Urgent', engine: 'xtts', preview_url: null } as SpeakerProfile,
    ];
    render(<Harness speakerProfiles={[...profiles, ...extra]} />);
    fireEvent.click(rowButton('cast-row-marcus'));
    const select = await screen.findByTestId('variation-switch') as HTMLSelectElement;
    expect(select.tagName).toBe('SELECT');
    expect(Array.from(select.options).map((option) => option.textContent)).toEqual(['Default', 'Whisper', 'Commanding', 'Urgent']);
    fireEvent.change(select, { target: { value: 'Marcus Reed - Urgent' } });
    expect(shell.profile).toBe('Marcus Reed - Urgent');
  });

  it('the preview button plays the row’s voice through the player bus', () => {
    render(<Harness />);
    fireEvent.click(within(screen.getByTestId('cast-row-marcus')).getByRole('button', { name: 'Play Marcus preview' }));
    expect(getSnapshot().audioUrl).toBe('/preview/marcus.mp3');
    expect(getSnapshot().scope).toBe('preview');
  });

  it('tool switch, brush size and the pinned Stage Direction and Performance Cue entries drive the same tool state', async () => {
    render(<Harness />);
    // Brush size is a pop-up menu under the cast list (M3), not a second segmented control.
    fireEvent.click(screen.getByTestId('brush-size'));
    const brushMenu = await screen.findByRole('menu', { name: 'Brush size: Sentence' });
    fireEvent.click(within(brushMenu).getByRole('menuitemradio', { name: 'Word' }));
    expect(shell.brush).toBe('word');
    expect(screen.getByTestId('brush-size')).toHaveAccessibleName('Brush size: Word');
    fireEvent.click(rowButton('cast-row-stage'));
    expect(shell.tool).toBe('stage');
    expect(within(screen.getByTestId('cast-tool-switch')).getByRole('radio', { name: 'Stage' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(rowButton('cast-row-cue'));
    expect(shell.tool).toBe('cue');
    fireEvent.click(within(screen.getByTestId('cast-tool-switch')).getByRole('radio', { name: 'Select' }));
    expect(shell.tool).toBe('select');
  });

  it('arrow keys move through the cast with one tab stop, and Enter arms the focused row', () => {
    render(<Harness onOpenAddVoice={vi.fn()} />);
    const narrator = rowButton('cast-row-narrator');
    const marcusBtn = rowButton('cast-row-marcus');
    expect(narrator).toHaveAttribute('tabindex', '0');
    expect(marcusBtn).toHaveAttribute('tabindex', '-1');
    narrator.focus();
    fireEvent.keyDown(narrator, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(marcusBtn);
    expect(marcusBtn).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(marcusBtn, { key: 'Enter' });
    expect(shell.selected).toBe('marcus');
    // The performance brushes are their own group with their own tab stop.
    expect(rowButton('cast-row-stage')).toHaveAttribute('tabindex', '0');
  });

  it('the Add voice row opens the sheet; the armed Narrator offers its voice through the same sheet', async () => {
    const onOpenAddVoice = vi.fn();
    const onOpenNarratorVoice = vi.fn();
    render(<Harness onOpenAddVoice={onOpenAddVoice} onOpenNarratorVoice={onOpenNarratorVoice} />);
    fireEvent.click(rowButton('cast-row-add-voice'));
    expect(onOpenAddVoice).toHaveBeenCalledWith(expect.objectContaining({ top: expect.any(Number) }));
    expect(screen.queryByRole('combobox')).toBeNull();
    fireEvent.click(rowButton('cast-row-narrator'));
    fireEvent.click(await screen.findByTestId('narrator-voice'));
    expect(onOpenNarratorVoice).toHaveBeenCalledTimes(1);
  });

  it('a book character picked from the sheet is listed in this chapter before it has lines', () => {
    render(<Harness extraInChapterIds={new Set(['dov', 'guard'])} />);
    const list = screen.getByRole('list', { name: 'Cast' });
    expect(within(list).getByTestId('cast-row-dov')).toBeInTheDocument();
    expect(within(list).getByTestId('cast-row-guard')).toBeInTheDocument();
    expect(screen.queryByText(/Also in this book/)).toBeNull();
  });

  it('promote and delete stay on chapter-only rows only', async () => {
    const onPromoteCharacter = vi.fn();
    render(<Harness onPromoteCharacter={onPromoteCharacter} onDeleteCharacter={vi.fn()} />);
    expect(within(screen.getByTestId('cast-row-marcus')).queryByRole('button', { name: /^More actions/ })).toBeNull();
    fireEvent.click(within(screen.getByTestId('cast-row-maren')).getByRole('button', { name: 'More actions for Maren' }));
    fireEvent.click(await screen.findByText('Promote to book cast'));
    expect(onPromoteCharacter).toHaveBeenCalledWith('maren');
  });
});

describe('Cast voices as chips (the phone sheet, collapsed)', () => {
  it('shows Narrator, this chapter’s cast and + Voice as capsules that arm the brush', () => {
    const onOpenAddVoice = vi.fn();
    render(<Harness layout="chips" onOpenAddVoice={onOpenAddVoice} />);
    const chips = screen.getByTestId('cast-chips');
    const names = within(chips).getAllByRole('button').map((b) => b.textContent?.trim());
    expect(names).toEqual(['Narrator', 'Marcus', 'Maren', 'Voice']);
    // No full list, no brush menu in the compact sheet.
    expect(screen.queryByRole('list', { name: 'Cast' })).toBeNull();
    expect(screen.queryByTestId('brush-size')).toBeNull();

    const marcusChip = within(chips).getByRole('button', { name: 'Marcus' });
    fireEvent.click(marcusChip);
    expect(shell.selected).toBe('marcus');
    expect(shell.tool).toBe('voice');
    expect(within(screen.getByTestId('cast-chips')).getByRole('button', { name: 'Marcus' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(within(chips).getByRole('button', { name: 'Voice' }));
    expect(onOpenAddVoice).toHaveBeenCalledTimes(1);
  });
});

describe('Cast inspector headings', () => {
  it('follows the page title with second-level headings, so none is skipped', () => {
    render(<Harness />);
    expect(screen.getByRole('heading', { name: 'In this chapter', level: 2 })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
  });
});
