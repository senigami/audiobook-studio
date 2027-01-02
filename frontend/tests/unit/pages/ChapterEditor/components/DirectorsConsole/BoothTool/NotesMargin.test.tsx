import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { ChapterNote } from '@/api';
import { NotesMargin, type NotesMarginProps } from '@/pages/ChapterEditor/components/DirectorsConsole/BoothTool/NotesMargin';

const lineNumberById = new Map([['seg-1', 1], ['seg-2', 2], ['seg-3', 3]]);

function note(id: string, segmentId: string | null, text: string, extra: Partial<ChapterNote> = {}): ChapterNote {
  return {
    id, chapter_id: 'chapter-1', segment_id: segmentId, position_seconds: null, text, created_at: 1,
    rerender_job_id: null, rerender_requested_at: null, ...extra,
  };
}

function props(overrides: Partial<NotesMarginProps> = {}): NotesMarginProps {
  return {
    notes: [], lineNumberById, beside: false, container: null, anchorFor: () => null, selectedId: null, error: null,
    onSelect: vi.fn(), onRerender: vi.fn().mockResolvedValue(true), onDone: vi.fn().mockResolvedValue(true),
    ...overrides,
  };
}

describe('NotesMargin', () => {
  it('shows each note with its line number and time, never a raw line id', () => {
    const { container } = render(<NotesMargin {...props({ notes: [
      note('n1', 'seg-2', 'Mispronounced', { position_seconds: 75 }),
      note('n2', 'seg-2', 'No time on this one'),
      note('n3', 'seg-3', 'An hour in', { position_seconds: 3725 }),
    ] })} />);

    expect(within(screen.getByTestId('note-n1')).getByText('Line 2 · 1:15')).toBeInTheDocument();
    expect(within(screen.getByTestId('note-n2')).getByText('Line 2')).toBeInTheDocument();
    expect(within(screen.getByTestId('note-n3')).getByText('Line 3 · 1:02:05')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/seg-\d/);
  });

  it('a note is a button that chooses it; only the chosen one has actions', () => {
    const onSelect = vi.fn();
    const first = note('n1', 'seg-2', 'Again, slower');
    render(<NotesMargin {...props({ onSelect, selectedId: 'n2', notes: [first, note('n2', 'seg-3', 'Flat')] })} />);

    const button = screen.getByRole('button', { name: /Again, slower/ });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(within(screen.getByTestId('note-n1')).queryByRole('button', { name: /Done/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Flat/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button);
    expect(onSelect).toHaveBeenCalledWith(first);
  });

  it('the chosen note renders its line again or is marked done', async () => {
    const onRerender = vi.fn().mockResolvedValue(true);
    const onDone = vi.fn().mockResolvedValue(true);
    render(<NotesMargin {...props({ onRerender, onDone, selectedId: 'n1', notes: [note('n1', 'seg-2', 'Again')] })} />);

    fireEvent.click(screen.getByRole('button', { name: 'Render line 2 again' }));
    expect(onRerender).toHaveBeenCalledWith('n1');
    fireEvent.click(await screen.findByRole('button', { name: 'Done, remove the note on line 2' }));
    expect(onDone).toHaveBeenCalledWith('n1');
  });

  it('says a line was sent to render in place of the button', () => {
    render(<NotesMargin {...props({ selectedId: 'n1', notes: [
      note('n1', 'seg-3', 'Already asked', { rerender_job_id: 'job-1', rerender_requested_at: 5 }),
    ] })} />);

    expect(screen.getByText('Sent to render')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /again$/ })).not.toBeInTheDocument();
  });

  it('a note whose line is gone can be marked done but not rendered', () => {
    render(<NotesMargin {...props({ selectedId: 'n1', notes: [note('n1', 'seg-9', 'Orphan')] })} />);

    expect(screen.getByText('Line removed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /again/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Done, remove the note on a line no longer in the chapter' })).toBeInTheDocument();
  });
});
