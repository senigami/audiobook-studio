/**
 * LexiconPanel tests — R2: mock only the API boundary (fetchLexicon etc.)
 * No sleeps; waitFor for async state.
 *
 * LexiconPanel is the shared implementation used by both LexiconStage (tab)
 * and the Chapter Workspace dockable panel.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { LexiconPanel } from '@/pages/Book/components/LexiconPanel';
import type { LexiconEntry } from '@/types';

// ── Mocks ──────────────────────────────────────────────────────────────────────

vi.mock('@/api', () => ({
  api: {
    fetchLexicon: vi.fn(),
    addLexiconEntry: vi.fn(),
    updateLexiconEntry: vi.fn(),
    deleteLexiconEntry: vi.fn(),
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
});
