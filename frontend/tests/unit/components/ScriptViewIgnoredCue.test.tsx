import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { ScriptView } from '@/pages/ChapterEditor/components/ScriptView';

// Mock framer-motion if needed
vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  },
  AnimatePresence: ({ children }: any) => <>{children}</>,
}));

// Minimal ScriptViewResponse with three spans
const makeData = () => ({
  chapter_id: 'chap1',
  base_revision_id: 'r1',
  paragraphs: [
    { id: 'para1', span_ids: ['spanA', 'spanB', 'spanC'] },
  ],
  spans: [
    { id: 'spanA', order_index: 0, text_content: 'Alpha text.', safe_text: 'Alpha text.', status: 'idle', character_id: null, speaker_profile_name: null },
    { id: 'spanB', order_index: 1, text_content: 'Beta text.', safe_text: 'Beta text.', status: 'idle', character_id: null, speaker_profile_name: null },
    { id: 'spanC', order_index: 2, text_content: 'Gamma text.', safe_text: 'Gamma text.', status: 'idle', character_id: null, speaker_profile_name: null },
  ],
  render_batches: [],
  audio_groups: [],
});

const baseProps = {
  data: makeData(),
  characters: [],
  pendingSpanIds: new Set<string>(),
};

describe('ScriptView ignored cue', () => {
  const cued = {
    ...baseProps,
    showAnnotations: true,
    data: { ...baseProps.data, spans: baseProps.data.spans.map((span) => ({ ...span, text: span.text_content, performance_data: { kind: 'narration', performance: { delivery: { volume: 'whisper' } } } })) },
  } as typeof baseProps;

  it('turns the capsule amber and says why', () => {
    render(<ScriptView {...cued} cueIgnoredReason={() => 'It cannot act cues.'} />);
    const capsule = screen.getByTestId(`cue-capsule-${cued.data.spans[0].id}`);
    expect(capsule).toHaveClass('is-ignored');
    expect(capsule).toHaveAccessibleName('[whispered]. It cannot act cues.');
  });

  it('leaves an acted cue alone', () => {
    render(<ScriptView {...cued} cueIgnoredReason={() => null} />);
    expect(screen.getByTestId(`cue-capsule-${cued.data.spans[0].id}`)).not.toHaveClass('is-ignored');
  });
});
