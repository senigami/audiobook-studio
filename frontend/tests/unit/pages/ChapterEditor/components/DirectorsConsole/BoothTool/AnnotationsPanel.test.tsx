import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { AnnotationsPanel, type AnnotationsPanelProps } from '@/pages/ChapterEditor/components/DirectorsConsole/BoothTool/AnnotationsPanel';

const lineNumberById = new Map<string, number>([
  ['seg-1', 1],
  ['seg-2', 2],
  ['seg-3', 3],
]);

function props(overrides: Partial<AnnotationsPanelProps> = {}): AnnotationsPanelProps {
  return {
    activeSegmentId: 'seg-1',
    onAddNote: vi.fn().mockResolvedValue(true),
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
