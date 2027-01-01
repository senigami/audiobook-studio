import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { AddChapterModal } from '@/pages/Book/components/AddChapterModal';

const pickStart = (name: 'Start blank' | 'Upload' | 'Paste') =>
  fireEvent.click(screen.getByRole('radio', { name }));

describe('AddChapterModal', () => {
  it('opens on Start blank with the suggested title, and Create starts a blank chapter', async () => {
    const onStartBlank = vi.fn();
    const onSubmit = vi.fn();
    render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={onSubmit} onStartBlank={onStartBlank} submitting={false} defaultTitle="Chapter 12" />);

    expect(screen.getByRole('heading', { name: 'New chapter' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Start blank' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText('Chapter title')).toHaveValue('Chapter 12');
    expect(screen.getByText('Opens in Write so you can start typing.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(onStartBlank).toHaveBeenCalledWith('Chapter 12');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('follows a late chapter count while the suggested title is untouched, never over typing', async () => {
    const props = { isOpen: true, onClose: vi.fn(), onSubmit: vi.fn(), submitting: false };
    const { rerender } = render(<AddChapterModal {...props} defaultTitle="Chapter 1" />);
    rerender(<AddChapterModal {...props} defaultTitle="Chapter 5" />);
    expect(await screen.findByDisplayValue('Chapter 5')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Chapter title'), { target: { value: 'Prologue' } });
    rerender(<AddChapterModal {...props} defaultTitle="Chapter 6" />);
    expect(await screen.findByDisplayValue('Prologue')).toBeInTheDocument();
  });

  it('rejects a whitespace-only title', async () => {
    const onSubmit = vi.fn();
    const onStartBlank = vi.fn();
    render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={onSubmit} onStartBlank={onStartBlank} submitting={false} />);

    fireEvent.change(screen.getByLabelText('Chapter title'), { target: { value: '   ' } });
    const create = await screen.findByRole('button', { name: 'Create' });
    expect(create).toBeDisabled();
    expect(screen.getByText('Give the chapter a title.')).toBeInTheDocument();

    fireEvent.click(create);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onStartBlank).not.toHaveBeenCalled();
  });

  it('Paste keeps Create disabled until there is text, then submits the trimmed title and text', async () => {
    const onSubmit = vi.fn();
    render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={onSubmit} onStartBlank={vi.fn()} submitting={false} />);

    fireEvent.change(screen.getByLabelText('Chapter title'), { target: { value: '  New Chapter  ' } });
    pickStart('Paste');
    expect(await screen.findByRole('button', { name: 'Create' })).toBeDisabled();
    fireEvent.change(await screen.findByLabelText('Chapter text'), { target: { value: 'Some text' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Create' }));

    expect(onSubmit).toHaveBeenCalledWith('New Chapter', 'Some text', null);
  });

  it('without a Start blank handler, a blank start submits an empty chapter', async () => {
    const onSubmit = vi.fn();
    render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={onSubmit} submitting={false} defaultTitle="Prologue" />);
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(onSubmit).toHaveBeenCalledWith('Prologue', '', null);
  });

  // #610: the APG radio pattern, arrow keys move and select, wrapping at the ends.
  it('arrow keys move between Start blank, Upload and Paste and select as they go', async () => {
    render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} onImportFiles={vi.fn()} submitting={false} />);
    const blank = screen.getByRole('radio', { name: 'Start blank' });
    blank.focus();
    fireEvent.keyDown(blank, { key: 'ArrowRight' });
    const upload = await screen.findByRole('radio', { name: 'Upload' });
    expect(upload).toHaveFocus();
    expect(upload).toHaveAttribute('aria-checked', 'true');
    expect(await screen.findByTestId('chapter-drop-zone')).toBeInTheDocument();

    fireEvent.keyDown(blank, { key: 'ArrowLeft' });
    expect(await screen.findByRole('radio', { name: 'Paste' })).toHaveAttribute('aria-checked', 'true');
  });
});

describe('AddChapterModal drop zone', () => {
  // The drop zone lives under Upload: switch to it first.
  const dropFiles = (files: File[]) => {
    if (!screen.queryByTestId('chapter-drop-zone')) pickStart('Upload');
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
    expect(screen.getByText('Use .docx, .txt, .md or .epub')).toBeInTheDocument();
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

  it('removes a row with its Remove button, so it is not imported', async () => {
    const onImportFiles = vi.fn();
    render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} onImportFiles={onImportFiles} submitting={false} />);
    const a = new File(['one two three'], 'ch01.txt', { type: 'text/plain' });
    const b = new File(['four five'], 'ch02.txt', { type: 'text/plain' });
    dropFiles([a, b]);
    await waitFor(() => expect(screen.getAllByText('Ready')).toHaveLength(2));

    fireEvent.click(screen.getByRole('button', { name: 'Remove ch01.txt' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Add 1 chapter' }));
    expect(onImportFiles).toHaveBeenCalledWith([b]);
  });

  describe('.epub files', () => {
    afterEach(() => { vi.unstubAllGlobals(); });

    const epub = () => new File(['PK'], 'salt-road.epub', { type: 'application/epub+zip' });
    const bookResponse = () => new Response(JSON.stringify({
      status: 'ok',
      title: 'The Salt Road',
      chapters: [
        { title: 'Prologue', text: 'Before it began.', word_count: 3 },
        { title: 'One / The Gate', text: 'The gate stood open.', word_count: 4 },
        { title: 'Two', text: 'They walked on.', word_count: 3 },
      ],
    }), { status: 200 });

    it('lists the book\'s chapters for review and imports the ones kept, in order, titled as the book titles them', async () => {
      const fetchMock = vi.fn(async () => bookResponse());
      vi.stubGlobal('fetch', fetchMock);
      const onImportFiles = vi.fn();
      render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} onImportFiles={onImportFiles} submitting={false} />);
      dropFiles([epub()]);

      expect(await screen.findByText('Prologue')).toBeInTheDocument();
      expect(screen.getByText('One - The Gate')).toBeInTheDocument();
      expect(screen.getByText('4 words')).toBeInTheDocument();
      expect(screen.queryByText('salt-road.epub')).not.toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][0]).toBe('/api/chapters/epub-preview');
      // The book is the request body itself, so the server can count it as it arrives.
      expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body).toBeInstanceOf(File);

      fireEvent.click(screen.getByRole('button', { name: 'Remove Prologue' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Add 2 chapters' }));

      const files = onImportFiles.mock.calls[0][0] as File[];
      expect(files.map((f) => f.name)).toEqual(['One - The Gate.txt', 'Two.txt']);
      const text = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsText(files[0]);
      });
      expect(text).toBe('The gate stood open.');
    });

    it('keeps two chapters with the same title and length as two rows', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
        status: 'ok', title: '', chapters: [
          { title: 'Interlude', text: 'aaaa', word_count: 1 },
          { title: 'Interlude', text: 'bbbb', word_count: 1 },
        ],
      }), { status: 200 })));
      render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} onImportFiles={vi.fn()} submitting={false} />);
      dropFiles([epub()]);

      expect(await screen.findByRole('button', { name: 'Add 2 chapters' })).toBeEnabled();
    });

    it('skips a book the server refuses and says why', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'error', message: "This EPUB is copy-protected, so Studio can't read it." }), { status: 400 })));
      render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} onImportFiles={vi.fn()} submitting={false} />);
      dropFiles([epub()]);

      expect(await screen.findByText('Skipped')).toBeInTheDocument();
      expect(screen.getByText("This EPUB is copy-protected, so Studio can't read it.")).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add 0 chapters' })).toBeDisabled();
    });
  });

  describe('.docx and .md files', () => {
    afterEach(() => { vi.unstubAllGlobals(); });

    it('Upload shows the drop zone types and accepts them in the browse picker', () => {
      const { container } = render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} onImportFiles={vi.fn()} submitting={false} />);
      expect(container.querySelector('input[type="file"]')).toBeNull();
      pickStart('Upload');
      expect(container.querySelector('input[type="file"]')).not.toBeNull();
      expect(screen.queryByText('.docx, .txt, .md or .epub, several at once')).toBeInTheDocument();
      // Each file is titled from its name, so the title field steps aside.
      expect(screen.queryByLabelText('Chapter title')).toBeNull();
      expect(screen.queryByText('Each file becomes a chapter named after the file. An EPUB becomes one chapter for each entry in its contents list.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Create' })).toBeDisabled();
      expect((container.querySelector('input[type="file"]') as HTMLInputElement).accept).toBe('.docx,.txt,.md,.epub');
    });

    it('asks the server for the word count of a .docx or .md row and lists it as Ready', async () => {
      const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
        const file = (init?.body as FormData).get('file') as File;
        const words = file.name.endsWith('.docx') ? 2140 : 7;
        return new Response(JSON.stringify({ status: 'ok', word_count: words }), { status: 200 });
      });
      vi.stubGlobal('fetch', fetchMock);
      const onImportFiles = vi.fn();
      render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} onImportFiles={onImportFiles} submitting={false} />);
      const docx = new File(['PK'], 'ch08.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
      const md = new File(['# Title'], 'ch09.md', { type: 'text/markdown' });
      dropFiles([docx, md]);

      expect(await screen.findByText('2,140 words')).toBeInTheDocument();
      expect(await screen.findByText('7 words')).toBeInTheDocument();
      expect(screen.queryByText('Not supported')).not.toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock.mock.calls.every(([url]) => url === '/api/chapters/import-preview')).toBe(true);
      fireEvent.click(await screen.findByRole('button', { name: 'Add 2 chapters' }));
      expect(onImportFiles).toHaveBeenCalledWith([docx, md]);
    });

    it('skips a .docx the server cannot read', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'error', message: 'This .docx file could not be opened.' }), { status: 400 })));
      render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} onImportFiles={vi.fn()} submitting={false} />);
      dropFiles([new File(['nope'], 'broken.docx')]);
      expect(await screen.findByText('Skipped')).toBeInTheDocument();
      expect(screen.getByText("Couldn't read this file")).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add 0 chapters' })).toBeDisabled();
    });

    it('still counts a .txt row in the browser without a request', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} onImportFiles={vi.fn()} submitting={false} />);
      dropFiles([new File(['one two three'], 'ch01.txt', { type: 'text/plain' })]);
      expect(await screen.findByText('3 words')).toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
