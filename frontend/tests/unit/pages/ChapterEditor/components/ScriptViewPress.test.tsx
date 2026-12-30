import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ScriptView } from '@/pages/ChapterEditor/components/ScriptView';
import type { ScriptSpan, ScriptViewResponse } from '@/types';

// A save can redraw the lines while the button is held. The browser then sends
// the click to whatever is under the pointer, so the press has to be kept.

const span = (id: string, order_index: number, text: string, extra: Partial<ScriptSpan> = {}): ScriptSpan => ({
  id, order_index, text, sanitized_text: text, character_id: null, speaker_profile_name: null, status: 'draft',
  audio_file_path: null, audio_generated_at: null, char_count: text.length, sanitized_char_count: text.length, ...extra,
});
const cue = { kind: 'narration' as const, rendering: {}, performance: { acting_note: 'soft' } };
const data = (spans: ScriptSpan[]) => ({
  chapter_id: 'c', base_revision_id: 'rev', paragraphs: [{ id: 'p1', span_ids: spans.map((s) => s.id) }], spans,
  render_batches: [{ id: 'bat', span_ids: ['s1'], status: 'queued', estimated_work_weight: 1 }], audio_groups: [],
}) as unknown as ScriptViewResponse;

const before = data([span('s1', 0, 'sat down', { status: 'rendered', performance_data: cue })]);
const after = data([span('s1', 0, 'sat ', { status: 'rendered', performance_data: cue }), span('n1', 1, 'down', { performance_data: cue })]);

const handlers = () => ({ onPaintTarget: vi.fn(), onMatchVoice: vi.fn(), onPlaySpan: vi.fn(), onGenerateBatch: vi.fn(), onOpenCue: vi.fn() });

function setup(props: Record<string, unknown> = {}) {
  const calls = handlers();
  const view = (shown: ScriptViewResponse) => (
    <ScriptView
      data={shown} characters={[]} pendingSpanIds={new Set()} surface="canvas" hideToolbarControls showAnnotations paintArmed
      engines={[{ engine_id: 'xtts', enabled: true, status: 'ready' } as never]} {...calls} {...props}
    />
  );
  const { container, rerender } = render(view(before));
  return { calls, container, redraw: () => rerender(view(after)) };
}

const margin = (container: HTMLElement) => container.querySelector<HTMLElement>('.book-paragraph-text')!;
const press = (el: Element, init: Record<string, unknown> = {}) => fireEvent.pointerDown(el, { button: 0, clientX: 10, clientY: 10, pointerId: 1, ...init });
/** Release with the line redrawn: the click lands on the paragraph. */
const release = (el: Element, init: Record<string, unknown> = {}) => {
  fireEvent.pointerUp(el, { button: 0, clientX: 10, clientY: 10, pointerId: 1, ...init });
  fireEvent.click(el, { detail: 1 });
};

describe('a press that the page redraws under', () => {
  beforeEach(() => window.getSelection()?.removeAllRanges());

  it.each([
    ['a sentence', 'sentence', () => screen.getByTestId('script-span-s1'), { kind: 'spans', spanIds: ['s1'], anchorSpanId: 's1' }],
    ['a paragraph from a line', 'paragraph', () => screen.getByTestId('script-span-s1'), { kind: 'spans', spanIds: ['s1'], anchorSpanId: 's1' }],
    ['a paragraph from its margin', 'paragraph', () => document.querySelector('.book-paragraph-text')!, { kind: 'spans', spanIds: ['s1'], anchorSpanId: 's1' }],
  ])('paints %s once, with the lines seen at the press', (_name, brushSize, pressed, target) => {
    const { calls, container, redraw } = setup({ brushSize });
    press(pressed());
    redraw();
    release(margin(container));

    expect(calls.onPaintTarget.mock.calls).toEqual([[target, expect.anything(), before.spans]]);
  });

  it('paints the word under the press', () => {
    const { calls, container, redraw } = setup({ brushSize: 'word' });
    const textEl = screen.getByTestId('script-span-s1').querySelector('.script-span-text')!;
    (document as unknown as { caretRangeFromPoint: () => Range }).caretRangeFromPoint = () => {
      const range = document.createRange();
      range.setStart(textEl.firstChild!, 5);
      return range;
    };
    press(textEl);
    redraw();
    release(margin(container));
    delete (document as unknown as { caretRangeFromPoint?: unknown }).caretRangeFromPoint;

    expect(calls.onPaintTarget).toHaveBeenCalledTimes(1);
    expect(calls.onPaintTarget.mock.calls[0][0].range).toMatchObject({ start_offset: 4, end_offset: 8 });
  });

  it('matches the voice of the line pressed', () => {
    const { calls, container, redraw } = setup({ matchVoiceArmed: true });
    press(screen.getByTestId('script-span-s1'));
    redraw();
    release(margin(container));

    expect(calls.onMatchVoice.mock.calls).toEqual([[before.spans[0]]]);
    expect(calls.onPaintTarget).not.toHaveBeenCalled();
  });

  it.each([
    ['Play', () => screen.getByTitle('Play Audio'), 'onPlaySpan', ['s1']],
    ['Generate', () => screen.getByTestId('generate-span-s1'), 'onGenerateBatch', [['s1']]],
    ['the cue capsule', () => screen.getByTestId('cue-capsule-s1'), 'onOpenCue', ['s1', expect.anything(), before.spans]],
    ['the cue marker', () => screen.getByTestId('gutter-glyph-cue-s1'), 'onOpenCue', ['s1', expect.anything(), before.spans]],
  ] as const)('still presses %s once', (_name, pressed, handler, args) => {
    const { calls, container, redraw } = setup();
    press(pressed());
    redraw();
    release(margin(container));

    expect(calls[handler].mock.calls).toEqual([args]);
    expect(calls.onPaintTarget).not.toHaveBeenCalled();
  });

  it('paints once when the click still reaches the line', () => {
    const { calls, redraw } = setup();
    press(screen.getByTestId('script-span-s1'));
    redraw();
    release(screen.getByTestId('script-span-s1'));

    expect(calls.onPaintTarget).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['released on another word', {}, { clientX: 60 }],
    ['with the right button', { button: 2 }, { button: 2 }],
  ])('paints nothing when %s', (_name, down, up) => {
    const { calls, container, redraw } = setup();
    press(screen.getByTestId('script-span-s1'), down);
    redraw();
    release(margin(container), up);

    expect(calls.onPaintTarget).not.toHaveBeenCalled();
  });

  it('paints nothing when the touch turns into a scroll', () => {
    const { calls, container, redraw } = setup();
    press(screen.getByTestId('script-span-s1'));
    redraw();
    fireEvent.pointerCancel(margin(container), { pointerId: 1 });
    release(margin(container));

    expect(calls.onPaintTarget).not.toHaveBeenCalled();
  });

  it('leaves a press with nothing redrawn to the click', () => {
    const { calls } = setup();
    press(screen.getByTestId('script-span-s1'));
    release(screen.getByTestId('script-span-s1'));

    expect(calls.onPaintTarget.mock.calls).toEqual([[expect.anything(), expect.anything()]]);
  });
});
