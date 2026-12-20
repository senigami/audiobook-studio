import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ScriptView } from '@/pages/ChapterEditor/components/ScriptView';
import type { ScriptSpan, ScriptViewResponse } from '@/types';

function span(id: string, text: string, extra: Partial<ScriptSpan> = {}): ScriptSpan {
  return { id, order_index: 0, text, sanitized_text: text, character_id: null, speaker_profile_name: null, status: 'draft', audio_file_path: null, audio_generated_at: null, char_count: text.length, sanitized_char_count: text.length, ...extra };
}

const data: ScriptViewResponse = {
  chapter_id: 'c',
  base_revision_id: 'rev',
  paragraphs: [{ id: 'p1', span_ids: ['s1', 's2'] }, { id: 'p2', span_ids: ['s3'] }],
  spans: [
    span('s1', 'The guard laughed.'),
    span('s2', 'He turned away.', { performance_data: { kind: 'stage_direction', rendering: {} } }),
    span('s3', 'Run now.', { character_id: 'marcus', performance_data: { kind: 'dialogue', rendering: {}, performance: { acting_note: 'voice catches', delivery: { pace: 'slow', pitch: null, volume: null, pause_before_ms: null, pause_after_ms: null, emphasis: [] } } } }),
  ],
  render_batches: [],
  audio_groups: [],
} as ScriptViewResponse;

const characters = [{ id: 'marcus', name: 'Marcus', color: '#7F77DD' }] as never;

function renderView(props: Partial<React.ComponentProps<typeof ScriptView>> = {}) {
  const onPaintTarget = vi.fn();
  const onMatchVoice = vi.fn();
  const onOpenCue = vi.fn();
  render(
    <ScriptView
      data={data}
      characters={characters}
      pendingSpanIds={new Set()}
      surface="canvas"
      paintArmed
      brushSize="sentence"
      onPaintTarget={onPaintTarget}
      onMatchVoice={onMatchVoice}
      onOpenCue={onOpenCue}
      showAnnotations
      keyboardNav
      hideToolbarControls
      {...props}
    />,
  );
  return { onPaintTarget, onMatchVoice, onOpenCue };
}

// jsdom has no layout; point the caret at a fixed character of the clicked text.
function stubCaret(textNode: Node, offset: number) {
  (document as unknown as { caretRangeFromPoint: () => Range }).caretRangeFromPoint = () => {
    const range = document.createRange();
    range.setStart(textNode, offset);
    return range;
  };
}

afterEach(() => {
  delete (document as unknown as { caretRangeFromPoint?: unknown }).caretRangeFromPoint;
});

describe('ScriptView painting on the canvas', () => {
  it('the canvas surface has no panel card', () => {
    renderView();
    const container = document.querySelector('.script-view-container')!;
    expect(container).toHaveClass('script-view-container--canvas');
    expect(container).not.toHaveClass('glass-panel');
  });

  it('sentence brush paints the clicked line', () => {
    const { onPaintTarget } = renderView();
    fireEvent.click(screen.getByTestId('script-span-s1'));
    expect(onPaintTarget).toHaveBeenCalledWith({ kind: 'spans', spanIds: ['s1'], anchorSpanId: 's1' }, expect.anything());
  });

  it('paragraph brush paints every line of the paragraph', () => {
    const { onPaintTarget } = renderView({ brushSize: 'paragraph' });
    fireEvent.click(screen.getByTestId('script-span-s1'));
    expect(onPaintTarget).toHaveBeenCalledWith({ kind: 'spans', spanIds: ['s1', 's2'], anchorSpanId: 's1' }, expect.anything());
  });

  it('word brush paints just the word under the pointer as a range', () => {
    const { onPaintTarget } = renderView({ brushSize: 'word' });
    const text = screen.getByTestId('script-span-s1').querySelector('.script-span-text')!;
    const node = Array.from(text.childNodes).find((n) => n.nodeType === Node.TEXT_NODE)!;
    stubCaret(node, 6); // inside "guard"
    fireEvent.click(screen.getByTestId('script-span-s1'));
    expect(onPaintTarget).toHaveBeenCalledWith({
      kind: 'range',
      anchorSpanId: 's1',
      range: { start_span_id: 's1', start_offset: 4, end_span_id: 's1', end_offset: 9 },
    }, expect.anything());
  });

  it('maps a word in safe text to the corresponding source word', () => {
    const safeData = { ...data, spans: data.spans.map((s) => s.id === 's1' ? { ...s, sanitized_text: 'The sentry laughed.' } : s) };
    const { onPaintTarget } = renderView({ brushSize: 'word', showSafeText: true, data: safeData });
    const text = screen.getByTestId('script-span-s1').querySelector('.script-span-text')!;
    stubCaret(Array.from(text.childNodes).find((n) => n.nodeType === Node.TEXT_NODE)!, 13);
    fireEvent.click(screen.getByTestId('script-span-s1'));
    expect(onPaintTarget).toHaveBeenCalledWith({
      kind: 'range', anchorSpanId: 's1',
      range: { start_span_id: 's1', start_offset: 10, end_span_id: 's1', end_offset: 18 },
    }, expect.anything());
  });

  it('uses the word index when the clicked safe word itself changed', () => {
    const safeData = { ...data, spans: data.spans.map((s) => s.id === 's1' ? { ...s, sanitized_text: 'The sentry laughed.' } : s) };
    const { onPaintTarget } = renderView({ brushSize: 'word', showSafeText: true, data: safeData });
    const text = screen.getByTestId('script-span-s1').querySelector('.script-span-text')!;
    stubCaret(Array.from(text.childNodes).find((n) => n.nodeType === Node.TEXT_NODE)!, 6);
    fireEvent.click(screen.getByTestId('script-span-s1'));
    expect(onPaintTarget).toHaveBeenCalledWith({
      kind: 'range', anchorSpanId: 's1',
      range: { start_span_id: 's1', start_offset: 4, end_span_id: 's1', end_offset: 9 },
    }, expect.anything());
  });

  it('maps an unchanged word after a safe-text expansion back to its source offset', () => {
    const safeData = { ...data, spans: data.spans.map((s) => s.id === 's1' ? { ...s, text: 'Use 3/4 cup now.', sanitized_text: 'Use 3 out of 4 cup now.' } : s) };
    const { onPaintTarget } = renderView({ brushSize: 'word', showSafeText: true, data: safeData });
    const text = screen.getByTestId('script-span-s1').querySelector('.script-span-text')!;
    stubCaret(Array.from(text.childNodes).find((n) => n.nodeType === Node.TEXT_NODE)!, 16);
    fireEvent.click(screen.getByTestId('script-span-s1'));
    expect(onPaintTarget).toHaveBeenCalledWith({
      kind: 'range', anchorSpanId: 's1',
      range: { start_span_id: 's1', start_offset: 8, end_span_id: 's1', end_offset: 11 },
    }, expect.anything());
  });

  it('Alt-click samples the line’s voice instead of painting', () => {
    const { onPaintTarget, onMatchVoice } = renderView();
    fireEvent.click(screen.getByTestId('script-span-s3'), { altKey: true });
    expect(onMatchVoice).toHaveBeenCalledWith(expect.objectContaining({ id: 's3', character_id: 'marcus' }));
    expect(onPaintTarget).not.toHaveBeenCalled();
  });

  it('with Match Voice armed, a plain click samples', () => {
    const { onMatchVoice } = renderView({ matchVoiceArmed: true });
    fireEvent.click(screen.getByTestId('script-span-s1'));
    expect(onMatchVoice).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }));
  });

  it('nothing paints while no brush is loaded', () => {
    const { onPaintTarget } = renderView({ paintArmed: false });
    fireEvent.click(screen.getByTestId('script-span-s1'));
    expect(onPaintTarget).not.toHaveBeenCalled();
  });
});

describe('annotations', () => {
  it.each(['book', 'script'] as const)('%s view shows stage and cue glyphs in the gutter, and the cue as a capsule', (viewMode) => {
    const { onOpenCue } = renderView({ viewMode });
    expect(screen.getByTestId('gutter-glyph-stage-s2')).toBeInTheDocument();
    expect(screen.getByTestId('script-span-s2')).toHaveClass('is-stage-direction');
    expect(screen.getByTestId('cue-capsule-s3')).toHaveTextContent('[slowly | voice catches]');
    fireEvent.click(screen.getByTestId('gutter-glyph-cue-s3'));
    expect(onOpenCue).toHaveBeenCalledWith('s3', expect.anything());
    fireEvent.click(screen.getByTestId('cue-capsule-s3'));
    expect(onOpenCue).toHaveBeenCalledTimes(2);
  });

  it('annotations stay hidden when the host does not ask for them', () => {
    renderView({ showAnnotations: false });
    expect(screen.queryByTestId('gutter-glyph-stage-s2')).toBeNull();
    expect(screen.queryByTestId('cue-capsule-s3')).toBeNull();
  });
});

describe('keyboard', () => {
  it('lines share one tab stop; arrows move it and Enter paints the focused line', () => {
    const { onPaintTarget } = renderView();
    const first = screen.getByTestId('script-span-s1');
    const second = screen.getByTestId('script-span-s2');
    expect(first).toHaveAttribute('tabindex', '0');
    expect(second).toHaveAttribute('tabindex', '-1');
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(second, { key: 'Enter' });
    expect(onPaintTarget).toHaveBeenCalledWith({ kind: 'spans', spanIds: ['s2'], anchorSpanId: 's2' }, expect.anything());
  });
});
