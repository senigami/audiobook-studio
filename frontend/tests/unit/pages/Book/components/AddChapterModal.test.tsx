import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { AddChapterModal } from '@/pages/Book/components/AddChapterModal';

describe('AddChapterModal', () => {
  it('rejects a whitespace-only title', () => {
    const onSubmit = vi.fn();
    render(
      <AddChapterModal
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        submitting={false}
      />
    );

    fireEvent.change(screen.getByPlaceholderText('e.g. Chapter 1'), { target: { value: '   ' } });

    const submitButton = screen.getByText('Add Chapter');
    expect(submitButton).toBeDisabled();

    fireEvent.click(submitButton);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('trims leading/trailing whitespace from the title before submitting', () => {
    const onSubmit = vi.fn();
    render(
      <AddChapterModal
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        submitting={false}
      />
    );

    fireEvent.change(screen.getByPlaceholderText('e.g. Chapter 1'), { target: { value: '  New Chapter  ' } });
    fireEvent.change(screen.getByPlaceholderText('Paste your chapter text here...'), { target: { value: 'Some text' } });
    fireEvent.click(screen.getByText('Add Chapter'));

    expect(onSubmit).toHaveBeenCalledWith('New Chapter', 'Some text', null);
  });

  it('Start blank creates an empty chapter with the trimmed title', () => {
    const onStartBlank = vi.fn();
    const onSubmit = vi.fn();
    render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={onSubmit} onStartBlank={onStartBlank} submitting={false} />);

    const blank = screen.getByRole('button', { name: 'Start blank' });
    expect(blank).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText('e.g. Chapter 1'), { target: { value: '  Prologue ' } });
    fireEvent.click(blank);

    expect(onStartBlank).toHaveBeenCalledWith('Prologue');
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('AddChapterModal drop zone', () => {
  const dropFiles = (files: File[]) => {
    fireEvent.drop(screen.getByTestId('chapter-drop-zone'), { dataTransfer: { types: ['Files'], files } });
  };

  it('lists dropped .txt files as Ready rows and imports them together', async () => {
    const onImportFiles = vi.fn();
    render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} onImportFiles={onImportFiles} submitting={false} />);
    const a = new File(['one two three'], 'ch01.txt', { type: 'text/plain' });
    const b = new File(['four five'], 'ch02.txt', { type: 'text/plain' });
    dropFiles([a, b]);

    await waitFor(() => expect(screen.getAllByText('Ready')).toHaveLength(2));
    expect(screen.getByText('3 words')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 chapters' }));
    expect(onImportFiles).toHaveBeenCalledWith([a, b]);
  });

  it('gives a wrong file type its own Not supported row and skips it', async () => {
    const onImportFiles = vi.fn();
    render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} onImportFiles={onImportFiles} submitting={false} />);
    const good = new File(['hello there'], 'ok.txt', { type: 'text/plain' });
    const bad = new File(['x'], 'cover.png', { type: 'image/png' });
    dropFiles([good, bad]);

    expect(screen.getByText('Not supported')).toBeInTheDocument();
    expect(screen.getByText('Use .txt')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Add 1 chapter' }));
    expect(onImportFiles).toHaveBeenCalledWith([good]);
  });

  it('keeps Add disabled when only unsupported files were dropped', () => {
    render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} onImportFiles={vi.fn()} submitting={false} />);
    dropFiles([new File(['x'], 'cover.png', { type: 'image/png' })]);
    expect(screen.getByRole('button', { name: 'Add 0 chapters' })).toBeDisabled();
  });
});
