import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { AddChapterModal } from '@/pages/Book/components/AddChapterModal';

describe('AddChapterModal', () => {
  it('rejects a whitespace-only title', async () => {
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

    const submitButton = await screen.findByText('Add Chapter');
    expect(submitButton).toBeDisabled();

    fireEvent.click(submitButton);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('trims leading/trailing whitespace from the title before submitting', async () => {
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
    fireEvent.change(await screen.findByPlaceholderText('Paste your chapter text here...'), { target: { value: 'Some text' } });
    fireEvent.click(await screen.findByText('Add Chapter'));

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

  it('gives the same file dropped twice one row', async () => {
    const onImportFiles = vi.fn();
    render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} onImportFiles={onImportFiles} submitting={false} />);
    const a = new File(['one two'], 'ch01.txt', { type: 'text/plain', lastModified: 1 });
    dropFiles([a]);
    dropFiles([a]);
    fireEvent.click(await screen.findByRole('button', { name: 'Add 1 chapter' }));
    expect(onImportFiles).toHaveBeenCalledWith([a]);
  });

  it('skips a file the browser cannot read instead of adding it as Ready', async () => {
    const onImportFiles = vi.fn();
    const readSpy = vi.spyOn(FileReader.prototype, 'readAsText').mockImplementation(function (this: FileReader) {
      queueMicrotask(() => this.onerror?.(new ProgressEvent('error') as ProgressEvent<FileReader>));
    });
    try {
      render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} onImportFiles={onImportFiles} submitting={false} />);
      dropFiles([new File(['x'], 'broken.txt', { type: 'text/plain' })]);
      expect(await screen.findByText('Skipped')).toBeInTheDocument();
      expect(screen.queryByText('Ready')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add 0 chapters' })).toBeDisabled();
    } finally {
      readSpy.mockRestore();
    }
  });

  it('keeps only the failed rows after an import, and blocks a second click while it runs', async () => {
    const a = new File(['one'], 'a.txt', { type: 'text/plain' });
    const b = new File(['two'], 'b.txt', { type: 'text/plain' });
    let finish: (failed: File[]) => void = () => {};
    const onImportFiles = vi.fn(() => new Promise<File[]>((resolve) => { finish = resolve; }));
    render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} onImportFiles={onImportFiles} submitting={false} />);
    dropFiles([a, b]);
    const add = await screen.findByRole('button', { name: 'Add 2 chapters' });
    fireEvent.click(add);
    const saving = await screen.findByRole('button', { name: 'Saving...' });
    expect(saving).toBeDisabled();
    fireEvent.click(saving);
    expect(onImportFiles).toHaveBeenCalledTimes(1);

    finish([b]);
    expect(await screen.findByRole('button', { name: 'Add 1 chapter' })).toBeEnabled();
    expect(screen.queryByText('a.txt')).not.toBeInTheDocument();
    expect(screen.getByText('b.txt')).toBeInTheDocument();
  });
});
