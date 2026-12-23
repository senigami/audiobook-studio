import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AnnotationsPanel } from '@/pages/ChapterEditor/components/DirectorsConsole/BoothTool/AnnotationsPanel';
import { saveAnnotation } from '@/store/annotations';

// Ported from frontend/tests/unit/pages/Book/stages/ReviewStage/AnnotationsPanel.test.tsx —
// AnnotationsPanel.tsx was relocated verbatim into BoothTool/ (see
// design-docs/plans/active/directors_console_activation/tasks/004-booth-tool.md);
// this file keeps its dedicated component-level coverage alive against the
// new location (task 007 deletes the old ReviewStage/ folder + its tests).
//
// Extended for the Booth-tab design-fixes pass:
// - the note-pinning fix (a note being typed must survive the playback-driven
//   activeSegmentId moving on, and must save against the segment the user
//   started noting, not whatever is active at save time)
// - ordinal display (no raw internal segment id ever renders)

const lineNumberById = new Map<string, number>([
  ['seg-1', 1],
  ['seg-2', 2],
  ['seg-3', 3],
]);

describe('AnnotationsPanel', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('can save a note and display it in the list', async () => {
    render(
      <AnnotationsPanel
        chapterId="chapter-1"
        activeSegmentId="seg-1"
        onSeekToSegment={vi.fn()}
        lineNumberById={lineNumberById}
      />
    );

    const textarea = screen.getByPlaceholderText(/Add a note for this line/i);
    fireEvent.change(textarea, { target: { value: 'This is my segment note' } });

    const saveButton = await screen.findByRole('button', { name: /Save Note/i });
    fireEvent.click(saveButton);

    // The note should show up in the list, addressed by its human-readable
    // ordinal — never the raw engine segment id.
    expect(await screen.findByText('This is my segment note', { selector: '.listen-list__subtitle' })).toBeInTheDocument();
    expect(screen.getByText('Line 1', { selector: '.listen-list__title' })).toBeInTheDocument();
  });

  it('calls onSeekToSegment when clicking on an annotation in the list', () => {
    saveAnnotation('chapter-1', 'seg-2', 'Playback target note');

    const seekMock = vi.fn();
    render(
      <AnnotationsPanel
        chapterId="chapter-1"
        activeSegmentId="seg-1"
        onSeekToSegment={seekMock}
        lineNumberById={lineNumberById}
      />
    );

    const annotationItem = screen.getByText('Playback target note');
    fireEvent.click(annotationItem);

    expect(seekMock).toHaveBeenCalledWith('seg-2');
  });

  it('deletes an annotation when clicking the delete button', () => {
    saveAnnotation('chapter-1', 'seg-3', 'Delete this note');

    render(
      <AnnotationsPanel
        chapterId="chapter-1"
        activeSegmentId="seg-1"
        onSeekToSegment={vi.fn()}
        lineNumberById={lineNumberById}
      />
    );

    expect(screen.getByText('Delete this note')).toBeInTheDocument();

    const deleteBtn = screen.getByRole('button', { name: /Delete note/i });
    fireEvent.click(deleteBtn);

    expect(screen.queryByText('Delete this note')).not.toBeInTheDocument();
  });

  it('never renders a raw internal segment id — only the human-readable ordinal', () => {
    saveAnnotation('chapter-1', 'seg-2', 'A note');

    const { container } = render(
      <AnnotationsPanel
        chapterId="chapter-1"
        activeSegmentId="seg-1"
        onSeekToSegment={vi.fn()}
        lineNumberById={lineNumberById}
      />
    );

    expect(screen.getByText('Line 2', { selector: '.listen-list__title' })).toBeInTheDocument();
    expect(screen.getByText(/Note on line/i)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/seg-1/);
    expect(container.textContent).not.toMatch(/seg-2/);
  });

  it('does NOT wipe the note being typed when activeSegmentId changes underneath it, and saves against the pinned segment', async () => {
    const { rerender } = render(
      <AnnotationsPanel
        chapterId="chapter-1"
        activeSegmentId="seg-1"
        onSeekToSegment={vi.fn()}
        lineNumberById={lineNumberById}
      />
    );

    const textarea = screen.getByPlaceholderText(/Add a note for this line/i);

    // User focuses and starts typing on segment 1 (pins notingSegmentId).
    fireEvent.focus(textarea);
    fireEvent.change(textarea, { target: { value: 'Half-typed note about the villain' } });

    // Playback moves the karaoke playhead on to segment 2 mid-sentence.
    rerender(
      <AnnotationsPanel
        chapterId="chapter-1"
        activeSegmentId="seg-2"
        onSeekToSegment={vi.fn()}
        lineNumberById={lineNumberById}
      />
    );

    // The textarea must still hold what the user typed — not cleared, not
    // replaced by segment 2's (empty) note.
    expect(
      screen.getByPlaceholderText(/Add a note for this line/i)
    ).toHaveValue('Half-typed note about the villain');

    // The panel must show which segment is being noted — the pinned one
    // (segment 1), not the now-active segment 2.
    expect(screen.getByText(/Note for line/i)).toBeInTheDocument();
    expect(screen.getByText('Note for line 1')).toBeInTheDocument();

    // Continue typing, then save — must persist against segment 1 (the
    // pinned target), not segment 2 (active at save time).
    fireEvent.change(screen.getByPlaceholderText(/Add a note for this line/i), {
      target: { value: 'Half-typed note about the villain, finished.' },
    });
    fireEvent.click(await screen.findByRole('button', { name: /Save Note/i }));

    expect(await screen.findByText('Half-typed note about the villain, finished.', { selector: '.listen-list__subtitle' })).toBeInTheDocument();
    expect(screen.getByText('Line 1', { selector: '.listen-list__title' })).toBeInTheDocument();
  });

  it('releases the pin on blur when the note is empty', async () => {
    const { rerender } = render(
      <AnnotationsPanel
        chapterId="chapter-1"
        activeSegmentId="seg-1"
        onSeekToSegment={vi.fn()}
        lineNumberById={lineNumberById}
      />
    );

    const textarea = screen.getByPlaceholderText(/Add a note for this line/i);
    fireEvent.focus(textarea);
    expect(await screen.findByText(/Note for line/i)).toBeInTheDocument();

    // Blur with no text typed — pin releases.
    fireEvent.blur(textarea);

    rerender(
      <AnnotationsPanel
        chapterId="chapter-1"
        activeSegmentId="seg-2"
        onSeekToSegment={vi.fn()}
        lineNumberById={lineNumberById}
      />
    );

    // No longer pinned — label should reflect the (now active) segment 2 again.
    expect(screen.getByText(/Note on line/i)).toBeInTheDocument();
  });
});
