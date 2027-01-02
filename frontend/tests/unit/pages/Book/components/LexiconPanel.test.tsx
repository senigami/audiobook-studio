/**
 * LexiconPanel tests — R2: mock only the API boundary (fetchLexicon etc.)
 * No sleeps; waitFor for async state.
 *
 * LexiconPanel is the shared implementation used by both LexiconStage (tab)
 * and the Chapter Workspace dockable panel.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { LexiconPanel } from '@/pages/Book/components/LexiconPanel';
import { LexiconPrefillContext } from '@/pages/Book/components/lexiconPrefill';
import { getSnapshot as playerState, resetPlayerBusForTests } from '@/store/playerBus';
import type { LexiconEntry } from '@/types';

// ── Mocks ──────────────────────────────────────────────────────────────────────

vi.mock('@/api', () => ({
  api: {
    fetchLexicon: vi.fn(),
    addLexiconEntry: vi.fn(),
    updateLexiconEntry: vi.fn(),
    deleteLexiconEntry: vi.fn(),
    previewLexiconEntry: vi.fn(),
    getProcessingQueue: vi.fn(),
  },
}));

const emitToastMock = vi.fn();
vi.mock('@/utils/toast', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/toast')>()),
  emitToast: (...args: unknown[]) => emitToastMock(...args),
}));

const undoToast = () => emitToastMock.mock.calls.find((c) => c[1]?.label === 'Undo');

// ── Fixtures ───────────────────────────────────────────────────────────────────

const ENTRIES: LexiconEntry[] = [
  { id: 'e1', project_id: 'book-1', word: 'Rowan', replacement: 'ROH-an', created_at: 1 },
  { id: 'e2', project_id: 'book-1', word: 'vale', replacement: 'VAYL', created_at: 2 },
];

// ── Tests ──────────────────────────────────────────────────────────────────────

describe('LexiconPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ---------- lists entries from fetchLexicon ---------------------------------

  it('lists entries returned by fetchLexicon', async () => {
    vi.mocked(api.fetchLexicon).mockResolvedValue(ENTRIES);

    render(<LexiconPanel projectId="book-1" />);

    expect(api.fetchLexicon).toHaveBeenCalledWith('book-1');

    const list = await screen.findByRole('list');
    expect(within(list).getByText('Rowan')).toBeInTheDocument();
    expect(within(list).getByText('ROH-an')).toBeInTheDocument();
    expect(within(list).getByText('vale')).toBeInTheDocument();
    expect(within(list).getByText('VAYL')).toBeInTheDocument();
  });

  it('re-fetches when projectId changes', async () => {
    vi.mocked(api.fetchLexicon).mockResolvedValue(ENTRIES);

    const { rerender } = render(<LexiconPanel projectId="book-1" />);
    await screen.findByRole('list');

    vi.mocked(api.fetchLexicon).mockResolvedValue([]);
    rerender(<LexiconPanel projectId="book-2" />);

    await waitFor(() => {
      expect(api.fetchLexicon).toHaveBeenCalledWith('book-2');
    });
  });

  // ---------- add calls addLexiconEntry and shows new entry ------------------

  it('add calls addLexiconEntry and the new entry appears in the list', async () => {
    vi.mocked(api.fetchLexicon).mockResolvedValue([]);
    const created: LexiconEntry = { id: 'e99', project_id: 'book-1', word: 'loam', replacement: 'lohm' };
    vi.mocked(api.addLexiconEntry).mockResolvedValue(created);

    render(<LexiconPanel projectId="book-1" />);
    await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Add entry/i }));

    const form = await screen.findByLabelText('Add pronunciation entry');
    fireEvent.change(within(form).getByLabelText('New word'), { target: { value: 'loam' } });
    fireEvent.change(await within(form).findByLabelText('New respelling'), { target: { value: 'lohm' } });
    fireEvent.click(await within(form).findByRole('button', { name: /Add/i }));

    await waitFor(() => {
      expect(api.addLexiconEntry).toHaveBeenCalledWith('book-1', 'loam', 'lohm');
    });

    await waitFor(() => {
      expect(screen.getByText('loam')).toBeInTheDocument();
      expect(screen.getByText('lohm')).toBeInTheDocument();
    });

    // Form should close
    expect(screen.queryByLabelText('Add pronunciation entry')).not.toBeInTheDocument();
  });

  // ---------- empty submit shows feedback instead of silently doing nothing --

  it('shows a toast and does not call addLexiconEntry when submitting a blank word', async () => {
    vi.mocked(api.fetchLexicon).mockResolvedValue([]);

    render(<LexiconPanel projectId="book-1" />);
    await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Add entry/i }));

    const form = await screen.findByLabelText('Add pronunciation entry');
    // Leave "New word" blank, only fill the respelling.
    fireEvent.change(within(form).getByLabelText('New respelling'), { target: { value: 'lohm' } });
    fireEvent.keyDown(await within(form).findByLabelText('New respelling'), { key: 'Enter' });

    await waitFor(() => {
      expect(emitToastMock).toHaveBeenCalledWith(expect.stringMatching(/word/i));
    });
    expect(api.addLexiconEntry).not.toHaveBeenCalled();
    // Form stays open so the user can fix the field.
    expect(screen.getByLabelText('Add pronunciation entry')).toBeInTheDocument();
  });

  it('shows a toast with the server error and reopens the form on a duplicate word', async () => {
    vi.mocked(api.fetchLexicon).mockResolvedValue([]);
    const error = new Error('A lexicon entry for "loam" already exists.');
    vi.mocked(api.addLexiconEntry).mockRejectedValue(error);

    render(<LexiconPanel projectId="book-1" />);
    await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Add entry/i }));
    const form = await screen.findByLabelText('Add pronunciation entry');
    fireEvent.change(within(form).getByLabelText('New word'), { target: { value: 'loam' } });
    fireEvent.change(await within(form).findByLabelText('New respelling'), { target: { value: 'lohm' } });
    fireEvent.click(await within(form).findByRole('button', { name: /Add/i }));

    await waitFor(() => {
      expect(emitToastMock).toHaveBeenCalledWith('A lexicon entry for "loam" already exists.');
    });
    // The form stays open (and mounted) rather than throwing unhandled.
    expect(screen.getByLabelText('Add pronunciation entry')).toBeInTheDocument();
  });

  // ---------- edit calls updateLexiconEntry ----------------------------------

  it('edit calls updateLexiconEntry with updated values', async () => {
    vi.mocked(api.fetchLexicon).mockResolvedValue(ENTRIES);
    const updated: LexiconEntry = { ...ENTRIES[0], replacement: 'ROE-an' };
    vi.mocked(api.updateLexiconEntry).mockResolvedValue(updated);

    render(<LexiconPanel projectId="book-1" />);
    await waitFor(() => expect(screen.getByText('Rowan')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Edit pronunciation for Rowan/i }));

    const editRegion = await screen.findByLabelText(/Edit entry for Rowan/);
    const replacementInput = within(editRegion).getByLabelText('Respelling');
    fireEvent.change(replacementInput, { target: { value: 'ROE-an' } });
    fireEvent.click(await within(editRegion).findByRole('button', { name: /Save entry/i }));

    await waitFor(() => {
      expect(api.updateLexiconEntry).toHaveBeenCalledWith('book-1', 'e1', 'Rowan', 'ROE-an');
    });

    await waitFor(() => {
      expect(screen.getByText('ROE-an')).toBeInTheDocument();
    });
  });

  it('shows a toast and does not call updateLexiconEntry when saving a blank respelling', async () => {
    vi.mocked(api.fetchLexicon).mockResolvedValue(ENTRIES);

    render(<LexiconPanel projectId="book-1" />);
    await waitFor(() => expect(screen.getByText('Rowan')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Edit pronunciation for Rowan/i }));
    const editRegion = await screen.findByLabelText(/Edit entry for Rowan/);
    fireEvent.change(within(editRegion).getByLabelText('Respelling'), { target: { value: '  ' } });
    fireEvent.click(await within(editRegion).findByRole('button', { name: /Save entry/i }));

    await waitFor(() => {
      expect(emitToastMock).toHaveBeenCalledWith(expect.stringMatching(/word/i));
    });
    expect(api.updateLexiconEntry).not.toHaveBeenCalled();
    // Still in edit mode so the user can fix the field.
    expect(screen.getByLabelText(/Edit entry for Rowan/)).toBeInTheDocument();
  });

  // ---------- delete calls deleteLexiconEntry --------------------------------

  it('delete hides the entry at once with an Undo toast, and calls deleteLexiconEntry after the window', async () => {
    vi.mocked(api.fetchLexicon).mockResolvedValue(ENTRIES);
    vi.mocked(api.deleteLexiconEntry).mockResolvedValue({ status: 'ok' });
    render(<LexiconPanel projectId="book-1" />);
    await waitFor(() => expect(screen.getByText('vale')).toBeInTheDocument());

    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: /Delete pronunciation for vale/i }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('vale')).not.toBeInTheDocument();
    expect(api.deleteLexiconEntry).not.toHaveBeenCalled();
    expect(undoToast()).toBeDefined();

    await act(async () => { vi.advanceTimersByTime(10000); });
    vi.useRealTimers();
    expect(api.deleteLexiconEntry).toHaveBeenCalledWith('book-1', 'e2');
  });

  it('Undo brings the entry back and never calls deleteLexiconEntry', async () => {
    vi.mocked(api.fetchLexicon).mockResolvedValue(ENTRIES);
    render(<LexiconPanel projectId="book-1" />);
    await waitFor(() => expect(screen.getByText('vale')).toBeInTheDocument());

    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: /Delete pronunciation for vale/i }));
    await act(async () => { undoToast()![1].onClick(); });
    await act(async () => { vi.advanceTimersByTime(8000); });
    vi.useRealTimers();

    expect(screen.getByText('vale')).toBeInTheDocument();
    expect(api.deleteLexiconEntry).not.toHaveBeenCalled();
  });

  it('restores the entry with a red toast when the server refuses', async () => {
    vi.mocked(api.fetchLexicon).mockResolvedValue(ENTRIES);
    vi.mocked(api.deleteLexiconEntry).mockRejectedValue(new Error('refused'));
    render(<LexiconPanel projectId="book-1" />);
    await waitFor(() => expect(screen.getByText('vale')).toBeInTheDocument());

    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: /Delete pronunciation for vale/i }));
    await act(async () => { vi.advanceTimersByTime(10000); });
    vi.useRealTimers();

    expect(await screen.findByText('vale')).toBeInTheDocument();
    expect(emitToastMock).toHaveBeenCalledWith(`Couldn't remove "vale"`, expect.anything(), expect.objectContaining({ tone: 'error' }));
  });
  // ---------- scope: book, series or every book -------------------------------

  describe('scope', () => {
    const openForm = async (series?: string | null) => {
      vi.mocked(api.fetchLexicon).mockResolvedValue([]);
      render(<LexiconPanel projectId="book-1" series={series} />);
      await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument());
      fireEvent.click(screen.getByRole('button', { name: /Add entry/i }));
      return screen.findByLabelText('Add pronunciation entry');
    };

    it('offers the series only to a book that has one, and starts on this book', async () => {
      const form = await openForm(null);
      const scope = within(form).getByLabelText('Applies to') as HTMLSelectElement;
      expect(scope.value).toBe('book');
      expect(within(scope).getAllByRole('option').map((o) => o.textContent)).toEqual(['This book', 'All books']);
    });

    it('saves an entry for the whole series and reads back which entries apply', async () => {
      const form = await openForm('The Saga');
      vi.mocked(api.addLexiconEntry).mockResolvedValue(
        { id: 'e5', project_id: 'book-1', word: 'Rowan', replacement: 'ROH-an', scope: 'series', active: true },
      );
      vi.mocked(api.fetchLexicon).mockResolvedValue([
        { id: 'e5', project_id: 'book-1', word: 'Rowan', replacement: 'ROH-an', scope: 'series', active: true },
      ]);
      const word = within(form).getByLabelText('New word');
      const respelling = within(form).getByLabelText('New respelling');
      const scope = within(form).getByLabelText('Applies to');
      const add = within(form).getByRole('button', { name: 'Add' });
      fireEvent.change(word, { target: { value: 'Rowan' } });
      fireEvent.change(respelling, { target: { value: 'ROH-an' } });
      fireEvent.change(scope, { target: { value: 'series' } });
      fireEvent.click(add);

      await waitFor(() => expect(api.addLexiconEntry).toHaveBeenCalledWith('book-1', 'Rowan', 'ROH-an', 'series'));
      const row = (await screen.findByText('Rowan')).closest('[role="listitem"]') as HTMLElement;
      expect(within(row).getByText('Series')).toBeInTheDocument();
      await waitFor(() => expect(api.fetchLexicon).toHaveBeenCalledTimes(2));
    });

    it('tags where an entry comes from and marks one a closer entry overrides', async () => {
      vi.mocked(api.fetchLexicon).mockResolvedValue([
        { id: 'g', project_id: 'other', word: 'Rowan', replacement: 'GLOBAL', scope: 'global', active: false },
        { id: 'b', project_id: 'book-1', word: 'Rowan', replacement: 'BOOK', scope: 'book', active: true },
      ]);
      render(<LexiconPanel projectId="book-1" />);

      const overridden = (await screen.findByText('GLOBAL')).closest('[role="listitem"]') as HTMLElement;
      expect(within(overridden).getByText('All books')).toBeInTheDocument();
      expect(within(overridden).getByText(/a closer entry wins/)).toBeInTheDocument();
      const winner = screen.getByText('BOOK').closest('[role="listitem"]') as HTMLElement;
      expect(within(winner).queryByText(/a closer entry wins/)).toBeNull();
      expect(within(winner).queryByText('Book')).toBeNull();
    });
  });

  // ---------- a word picked in the chapter text ---------------------------------

  it('opens the form with a word picked in the text, ready for its respelling', async () => {
    vi.mocked(api.fetchLexicon).mockResolvedValue([]);
    const { rerender } = render(
      <LexiconPrefillContext.Provider value={null}><LexiconPanel projectId="book-1" /></LexiconPrefillContext.Provider>,
    );
    await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument());
    expect(screen.queryByLabelText('Add pronunciation entry')).toBeNull();

    rerender(
      <LexiconPrefillContext.Provider value={{ word: 'Cthulhu', nonce: 1 }}>
        <LexiconPanel projectId="book-1" />
      </LexiconPrefillContext.Provider>,
    );

    const form = await screen.findByLabelText('Add pronunciation entry');
    expect(within(form).getByLabelText('New word')).toHaveValue('Cthulhu');
    expect(within(form).getByLabelText('New respelling')).toHaveFocus();

    rerender(
      <LexiconPrefillContext.Provider value={{ word: 'Nyarlathotep', nonce: 2 }}>
        <LexiconPanel projectId="book-1" />
      </LexiconPrefillContext.Provider>,
    );
    expect(within(screen.getByLabelText('Add pronunciation entry')).getByLabelText('New word')).toHaveValue('Nyarlathotep');
  });

  // ---------- Hear it: a test render of the respelling ---------------------------

  describe('Hear it', () => {
    const TAKE = { voice: 'Aria', job_id: 'abtest-00000001', audio_url: '/out/voice-ab-test/abtest-00000001/render.mp3', cloud: false };

    const openWithRespelling = async () => {
      vi.mocked(api.fetchLexicon).mockResolvedValue([]);
      render(<LexiconPanel projectId="book-1" />);
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      await press(screen.getByRole('button', { name: /Add entry/i }));
      const form = screen.getByLabelText('Add pronunciation entry');
      expect(within(form).getByRole('button', { name: /Hear it/ })).toBeDisabled();
      fireEvent.change(within(form).getByLabelText('New respelling'), { target: { value: 'kuh-THOO-loo' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      return form;
    };
    const press = async (element: HTMLElement) => {
      fireEvent.click(element);
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    };

    beforeEach(() => {
      vi.useFakeTimers();
      resetPlayerBusForTests();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('renders the respelling and plays it once the render has landed', async () => {
      vi.mocked(api.previewLexiconEntry).mockResolvedValue({ status: 'ok', results: [TAKE] });
      vi.mocked(api.getProcessingQueue).mockResolvedValue([{ id: TAKE.job_id, status: 'running' }]);
      const form = await openWithRespelling();

      await press(within(form).getByRole('button', { name: /Hear it/ }));

      expect(api.previewLexiconEntry).toHaveBeenCalledWith('book-1', 'kuh-THOO-loo', false);
      expect(within(form).getByRole('button', { name: /Rendering/ })).toBeDisabled();
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      expect(playerState().audioUrl).toBeNull();

      vi.mocked(api.getProcessingQueue).mockResolvedValue([{ id: TAKE.job_id, status: 'done' }]);
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });

      expect(playerState().audioUrl).toBe(TAKE.audio_url);
      expect(within(form).getByRole('button', { name: /Hear it/ })).toBeEnabled();
      expect(api.addLexiconEntry).not.toHaveBeenCalled();
    });

    it('asks before a cloud voice is sent the respelling', async () => {
      vi.mocked(api.previewLexiconEntry)
        .mockResolvedValueOnce({ status: 'confirm_cloud', cloud_voices: ['Sky'], message: 'cloud' })
        .mockResolvedValueOnce({ status: 'ok', results: [{ ...TAKE, voice: 'Sky', cloud: true }] });
      vi.mocked(api.getProcessingQueue).mockResolvedValue([]);
      const form = await openWithRespelling();

      await press(within(form).getByRole('button', { name: /Hear it/ }));

      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveTextContent('Sky uses a cloud engine');
      expect(api.previewLexiconEntry).toHaveBeenCalledTimes(1);
      await press(within(dialog).getByRole('button', { name: 'Send and hear it' }));
      expect(api.previewLexiconEntry).toHaveBeenLastCalledWith('book-1', 'kuh-THOO-loo', true);
    });

    it('says so when the test did not render, and plays nothing', async () => {
      vi.mocked(api.previewLexiconEntry).mockResolvedValue({ status: 'ok', results: [TAKE] });
      vi.mocked(api.getProcessingQueue).mockResolvedValue([{ id: TAKE.job_id, status: 'failed' }]);
      const form = await openWithRespelling();

      await press(within(form).getByRole('button', { name: /Hear it/ }));
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });

      expect(emitToastMock).toHaveBeenCalledWith(expect.stringContaining("Couldn't render the test"));
      expect(playerState().audioUrl).toBeNull();
    });
  });
});
