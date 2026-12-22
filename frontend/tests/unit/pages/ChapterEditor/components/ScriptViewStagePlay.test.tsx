import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { ScriptView } from '@/pages/ChapterEditor/components/ScriptView';
import { getSnapshot, resetPlayerBusForTests } from '@/store/playerBus';
import type { Character, SpeakerProfile } from '@/types';

const hero = { id: 'c1', name: 'Dorian', color: '#aa5500', speaker_profile_name: 'Dorian - Default' } as Character;
const profiles = [
  { name: 'Dorian - Default', is_default: true, variant_name: 'Default', preview_url: '/dorian.mp3', wav_count: 1, speed: 1, speaker_id: null },
] as unknown as SpeakerProfile[];

const data = {
  chapter_id: 'ch',
  spans: [
    { id: 's1', order_index: 0, text: 'Hello.', sanitized_text: 'Hello.', character_id: 'c1', speaker_profile_name: null, status: 'unprocessed', audio_file_path: null, audio_generated_at: null, char_count: 6, sanitized_char_count: 6 },
    { id: 's2', order_index: 1, text: 'Narration.', sanitized_text: 'Narration.', character_id: null, speaker_profile_name: null, status: 'unprocessed', audio_file_path: null, audio_generated_at: null, char_count: 10, sanitized_char_count: 10 },
  ],
  paragraphs: [{ id: 'p1', span_ids: ['s1', 's2'] }],
  render_batches: [],
};

describe('ScriptView Stage layout voice samples', () => {
  beforeEach(() => resetPlayerBusForTests());

  it('plays the saved sample of a character voice, and shows no button for a voice without one', () => {
    render(
      <ScriptView
        {...({ data, characters: [hero], pendingSpanIds: new Set(), speakerProfiles: profiles, viewMode: 'stage', hideToolbarControls: true } as any)}
      />,
    );

    const play = screen.getByRole('button', { name: 'Play Dorian sample' });
    fireEvent.click(play);
    expect(getSnapshot().audioUrl).toBe('/dorian.mp3');
    expect(screen.queryByRole('button', { name: 'Play Narrator sample' })).not.toBeInTheDocument();
  });

  it('lets narrator lines fall back to the chapter or book voice, as rendering does', () => {
    render(
      <ScriptView
        {...({ data, characters: [hero], pendingSpanIds: new Set(), speakerProfiles: [...profiles, { name: 'Book Voice', is_default: true, variant_name: 'Default', preview_url: '/book.mp3', wav_count: 1, speed: 1, speaker_id: null }], fallbackVoiceName: 'Book Voice', viewMode: 'stage', hideToolbarControls: true } as any)}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Play Narrator sample' }));
    expect(getSnapshot().audioUrl).toBe('/book.mp3');
  });

  it('an empty-string line voice does not block the character voice', () => {
    const blankLine = { ...data, spans: [{ ...data.spans[0], speaker_profile_name: '' }] };
    render(
      <ScriptView
        {...({ data: blankLine, characters: [hero], pendingSpanIds: new Set(), speakerProfiles: profiles, viewMode: 'stage', hideToolbarControls: true } as any)}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Play Dorian sample' }));
    expect(getSnapshot().audioUrl).toBe('/dorian.mp3');
  });
});
