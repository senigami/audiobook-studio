import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ScriptView } from '@/pages/ChapterEditor/components/ScriptView';
import type { ScriptSpan, ScriptViewResponse } from '@/types';

// #433: the server slices Python strings (code points); the DOM counts UTF-16
// units. Every range offset ScriptView posts must be in code points.

const EMOJI_LINE = '\u{1F600} Run now please.';

function span(id: string, text: string, extra: Partial<ScriptSpan> = {}): ScriptSpan {
  return { id, order_index: 0, text, sanitized_text: text, character_id: null, speaker_profile_name: null, status: 'draft', audio_file_path: null, audio_generated_at: null, char_count: text.length, sanitized_char_count: text.length, ...extra };
}

function dataWith(s1: ScriptSpan): ScriptViewResponse {
  return {
    chapter_id: 'c',
    base_revision_id: 'rev',
    paragraphs: [{ id: 'p1', span_ids: ['s1'] }],
    spans: [s1],
    render_batches: [],
    audio_groups: [],
  } as ScriptViewResponse;
}

function textNodeOf(spanId: string): Text {
  const el = screen.getByTestId(`script-span-${spanId}`).querySelector('.script-span-text')!;
  return Array.from(el.childNodes).find((n) => n.nodeType === Node.TEXT_NODE) as Text;
}

function selectInside(node: Text, start: number, end: number) {
  const range = document.createRange();
  // jsdom has no layout, so Range has no getBoundingClientRect.
  range.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
  range.setStart(node, start);
  range.setEnd(node, end);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
}

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  delete (document as unknown as { caretRangeFromPoint?: unknown }).caretRangeFromPoint;
});

describe('ScriptView range offsets', () => {
  it('a book selection after an emoji posts code-point offsets for the selected word', () => {
    const onAssignRange = vi.fn();
    const { container } = render(
      <ScriptView data={dataWith(span('s1', EMOJI_LINE))} characters={[]} pendingSpanIds={new Set()} activeCharacterId="marcus" onAssignRange={onAssignRange} />,
    );
    // UTF-16 indices 8..9 sit inside "now" (the emoji takes two units).
    selectInside(textNodeOf('s1'), 8, 9);
    fireEvent.mouseUp(container.querySelector('.script-view-container')!);
    fireEvent.click(container.querySelector('.selection-assign-btn')!);

    expect(onAssignRange).toHaveBeenCalledWith(expect.objectContaining({ start_offset: 6, end_offset: 9, character_id: 'marcus' }), expect.any(Array));
    expect(Array.from(EMOJI_LINE).slice(6, 9).join('')).toBe('now');
  });

  it('a real press on Assign gives the quoted words the voice', () => {
    const onAssignRange = vi.fn();
    const { container } = render(
      <ScriptView data={dataWith(span('s1', '"The character voice," said the narrator.'))} characters={[]} pendingSpanIds={new Set()} activeCharacterId="marcus" onAssignRange={onAssignRange} />,
    );
    selectInside(textNodeOf('s1'), 0, 22);
    fireEvent.mouseUp(container.querySelector('.script-view-container')!);
    // The press comes first, and removing the button on it loses the click.
    fireEvent.mouseDown(container.querySelector('.selection-assign-btn')!);
    fireEvent.click(container.querySelector('.selection-assign-btn')!);

    expect(onAssignRange).toHaveBeenCalledWith(expect.objectContaining({ start_offset: 0, end_offset: 22, character_id: 'marcus' }), expect.any(Array));
  });

  it.each([['above when there is room', 200, 160], ['below on the first line', 10, 38]])('opens the pop-up %s', (_name, y, top) => {
    const { container } = render(
      <ScriptView data={dataWith(span('s1', 'sat down'))} characters={[]} pendingSpanIds={new Set()} activeCharacterId="marcus" onAssignRange={vi.fn()} />,
    );
    selectInside(textNodeOf('s1'), 4, 8);
    window.getSelection()!.getRangeAt(0).getBoundingClientRect = () => new DOMRect(0, y, 40, 20);
    fireEvent.mouseUp(container.querySelector('.script-view-container')!);
    expect(container.querySelector<HTMLElement>('.selection-popover')!.style.top).toBe(`${top}px`);
  });

  it('hands Assign the lines the selection was made on, after a redraw', () => {
    const onAssignRange = vi.fn();
    const seen = dataWith(span('s1', 'sat down'));
    const view = (data: ScriptViewResponse) => <ScriptView data={data} characters={[]} pendingSpanIds={new Set()} activeCharacterId="marcus" onAssignRange={onAssignRange} />;
    const { container, rerender } = render(view(seen));
    selectInside(textNodeOf('s1'), 4, 8);
    fireEvent.mouseUp(container.querySelector('.script-view-container')!);
    rerender(view(dataWith(span('s1', 'sat '))));
    const assign = container.querySelector('.selection-assign-btn')!;
    fireEvent.mouseDown(assign);
    fireEvent.mouseUp(assign);
    fireEvent.click(container.querySelector('.selection-assign-btn')!);

    expect(onAssignRange).toHaveBeenCalledWith(expect.objectContaining({ start_offset: 4, end_offset: 8 }), seen.spans);
  });

  it('offers no range assignment while safe text that differs from the source is shown', () => {
    const onAssignRange = vi.fn();
    const { container } = render(
      <ScriptView
        data={dataWith(span('s1', 'Use 3/4 cup now.', { sanitized_text: 'Use 3 out of 4 cup now.' }))}
        characters={[]}
        pendingSpanIds={new Set()}
        activeCharacterId="marcus"
        onAssignRange={onAssignRange}
        showSafeText
      />,
    );
    selectInside(textNodeOf('s1'), 19, 22);
    fireEvent.mouseUp(container.querySelector('.script-view-container')!);

    expect(container.querySelector('.selection-assign-btn')).toBeNull();
  });

  it('offers no range assignment when the selection ends in a line whose safe text differs', () => {
    const data: ScriptViewResponse = {
      ...dataWith(span('s1', 'Run now please.')),
      paragraphs: [{ id: 'p1', span_ids: ['s1', 's2'] }],
      spans: [span('s1', 'Run now please.'), span('s2', 'Use 3/4 cup now.', { sanitized_text: 'Use 3 out of 4 cup now.' })],
    } as ScriptViewResponse;
    const { container } = render(
      <ScriptView data={data} characters={[]} pendingSpanIds={new Set()} activeCharacterId="marcus" onAssignRange={vi.fn()} showSafeText />,
    );
    const range = document.createRange();
    range.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
    range.setStart(textNodeOf('s1'), 5);
    range.setEnd(textNodeOf('s2'), 2);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    fireEvent.mouseUp(container.querySelector('.script-view-container')!);

    expect(container.querySelector('.selection-assign-btn')).toBeNull();
  });

  it('still offers range assignment with safe text shown when the line is unchanged by it', () => {
    const onAssignRange = vi.fn();
    const { container } = render(
      <ScriptView data={dataWith(span('s1', 'Run now please.'))} characters={[]} pendingSpanIds={new Set()} activeCharacterId="marcus" onAssignRange={onAssignRange} showSafeText />,
    );
    selectInside(textNodeOf('s1'), 5, 6);
    fireEvent.mouseUp(container.querySelector('.script-view-container')!);
    fireEvent.click(container.querySelector('.selection-assign-btn')!);

    expect(onAssignRange).toHaveBeenCalledWith(expect.objectContaining({ start_offset: 4, end_offset: 7 }), expect.any(Array));
  });

  it('the word brush after an emoji posts code-point offsets', () => {
    const onPaintTarget = vi.fn();
    render(
      <ScriptView data={dataWith(span('s1', EMOJI_LINE))} characters={[]} pendingSpanIds={new Set()} surface="canvas" paintArmed brushSize="word" onPaintTarget={onPaintTarget} hideToolbarControls />,
    );
    const node = textNodeOf('s1');
    (document as unknown as { caretRangeFromPoint: () => Range }).caretRangeFromPoint = () => {
      const range = document.createRange();
      range.setStart(node, 8); // inside "now"
      return range;
    };
    fireEvent.click(screen.getByTestId('script-span-s1'));

    expect(onPaintTarget).toHaveBeenCalledWith({
      kind: 'range',
      anchorSpanId: 's1',
      range: { start_span_id: 's1', start_offset: 6, end_span_id: 's1', end_offset: 9 },
    }, expect.anything());
  });
});
