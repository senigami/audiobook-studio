import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import type { ChapterNote } from '@/api';
import { AnnotationsPanel, type AnnotationsPanelProps } from '@/pages/ChapterEditor/components/DirectorsConsole/BoothTool/AnnotationsPanel';

const lineNumberById = new Map<string, number>([
  ['seg-1', 1],
  ['seg-2', 2],
  ['seg-3', 3],
]);

function note(id: string, segmentId: string | null, text: string, extra: Partial<ChapterNote> = {}): ChapterNote {
  return {
    id, chapter_id: 'chapter-1', segment_id: segmentId, position_seconds: null, text, created_at: 1,
    rerender_job_id: null, rerender_requested_at: null, ...extra,
  };
}

function props(overrides: Partial<AnnotationsPanelProps> = {}): AnnotationsPanelProps {
  return {
    notes: [],
    activeSegmentId: 'seg-1',
    onSeekToSegment: vi.fn(),
    onAddNote: vi.fn().mockResolvedValue(true),
    onDeleteNote: vi.fn().mockResolvedValue(true),
    onRerenderNote: vi.fn().mockResolvedValue(true),
    lineNumberById,
    ...overrides,
  };
}

const field = () => screen.getByPlaceholderText(/Add a note for this line/i);

describe('AnnotationsPanel', () => {
  it('saves a note against the current line and the time in the audio, then clears the field', async () => {
    const onAddNote = vi.fn().mockResolvedValue(true);
    render(<AnnotationsPanel {...props({ onAddNote, currentPosition: 42.9 })} />);

    fireEvent.change(field(), { target: { value: '  Too flat here  ' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Save note' }));

    await waitFor(() => expect(onAddNote).toHaveBeenCalledWith('seg-1', 'Too flat here', 42.9));
    await waitFor(() => expect(field()).toHaveValue(''));
  });

  it('keeps what was typed when the note could not be saved', async () => {
    const onAddNote = vi.fn().mockResolvedValue(false);
    render(<AnnotationsPanel {...props({ onAddNote, error: 'The note could not be saved.' })} />);

    fireEvent.change(field(), { target: { value: 'Keep me' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Save note' }));

    await waitFor(() => expect(onAddNote).toHaveBeenCalled());
    expect(field()).toHaveValue('Keep me');
    expect(screen.getByRole('status')).toHaveTextContent('The note could not be saved.');
  });

  it('lists each note with its line number and time, never a raw line id', () => {
    const { container } = render(<AnnotationsPanel {...props({ notes: [
      note('n1', 'seg-2', 'Mispronounced', { position_seconds: 75 }),
      note('n2', 'seg-2', 'No time on this one'),
      note('n3', 'seg-3', 'An hour in', { position_seconds: 3725 }),
    ] })} />);

    expect(within(screen.getByTestId('note-n1')).getByText('Line 2 · 1:15')).toBeInTheDocument();
    expect(within(screen.getByTestId('note-n2')).getByText('Line 2')).toBeInTheDocument();
    expect(within(screen.getByTestId('note-n3')).getByText('Line 3 · 1:02:05')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/seg-\d/);
  });

  it('jumps to the line of a clicked note', () => {
    const onSeekToSegment = vi.fn();
    render(<AnnotationsPanel {...props({ onSeekToSegment, notes: [note('n1', 'seg-2', 'Playback target note')] })} />);

    fireEvent.click(screen.getByText('Playback target note'));

    expect(onSeekToSegment).toHaveBeenCalledWith('seg-2');
  });

  it('sends a note\'s line to render again, and shows it was sent in place of the button', () => {
    const onRerenderNote = vi.fn().mockResolvedValue(true);
    render(<AnnotationsPanel {...props({ onRerenderNote, notes: [
      note('n1', 'seg-2', 'Again, slower'),
      note('n2', 'seg-3', 'Already asked', { rerender_job_id: 'job-1', rerender_requested_at: 5 }),
    ] })} />);

    expect(within(screen.getByTestId('note-n2')).getByText('Sent to render')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Render line 3 again' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Render line 2 again' }));

    expect(onRerenderNote).toHaveBeenCalledTimes(1);
    expect(onRerenderNote).toHaveBeenCalledWith('n1');
  });

  it('a note whose line is gone can be deleted but not rendered or jumped to', () => {
    const onDeleteNote = vi.fn().mockResolvedValue(true);
    const onSeekToSegment = vi.fn();
    render(<AnnotationsPanel {...props({ onDeleteNote, onSeekToSegment, notes: [note('n1', 'seg-9', 'Orphan')] })} />);

    expect(screen.getByText('Line removed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /again/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Orphan'));
    expect(onSeekToSegment).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete note on a line no longer in the chapter' }));
    expect(onDeleteNote).toHaveBeenCalledWith('n1');
  });

  it('keeps the note being typed, its line and its time when playback moves on', async () => {
    const onAddNote = vi.fn().mockResolvedValue(true);
    const { rerender } = render(<AnnotationsPanel {...props({ onAddNote, currentPosition: 12 })} />);

    fireEvent.focus(field());
    fireEvent.change(field(), { target: { value: 'Half-typed note about the villain' } });
    rerender(<AnnotationsPanel {...props({ onAddNote, activeSegmentId: 'seg-2', currentPosition: 30 })} />);

    expect(field()).toHaveValue('Half-typed note about the villain');
    expect(screen.getByText('Note for line 1 at 0:12')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(onAddNote).toHaveBeenCalledWith('seg-1', 'Half-typed note about the villain', 12));
  });

  it('releases the line on blur when nothing was typed', async () => {
    const { rerender } = render(<AnnotationsPanel {...props()} />);

    fireEvent.focus(field());
    expect(await screen.findByText(/Note for line 1/)).toBeInTheDocument();
    fireEvent.blur(field());
    rerender(<AnnotationsPanel {...props({ activeSegmentId: 'seg-2' })} />);

    expect(await screen.findByText(/Note on line 2/)).toBeInTheDocument();
  });
});
