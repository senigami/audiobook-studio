/** A line's render button says the first check is running, not that engines are off. */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ScriptView } from '@/pages/ChapterEditor/components/ScriptView';
import type { TtsEngine } from '@/types';

const data = {
  chapter_id: 'chap1',
  base_revision_id: 'r1',
  paragraphs: [{ id: 'p1', span_ids: ['s1'] }],
  spans: [{ id: 's1', order_index: 0, text: 'Alpha text.', status: 'idle', character_id: null, speaker_profile_name: 'Aria' }],
  render_batches: [{ id: 'b1', span_ids: ['s1'], status: 'idle' }],
  audio_groups: [],
} as never;
const engine = {
  engine_id: 'alpha', display_name: 'Alpha', enabled: false, status: 'unverified',
  first_start: { version: 1, state: 'checking', error: null },
} as unknown as TtsEngine;

describe('ScriptView during first start', () => {
  it('names the check in the line button tooltip', () => {
    render(
      <ScriptView
        data={data}
        characters={[]}
        pendingSpanIds={new Set()}
        engines={[engine]}
        speakerProfiles={[{ name: 'Aria', engine: 'alpha' } as never]}
      />,
    );

    expect(screen.getByTestId('generate-span-s1')).toHaveAttribute(
      'title', 'Alpha is getting ready. Voices turn on by themselves.',
    );
  });
});
