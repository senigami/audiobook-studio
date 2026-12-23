import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectBackupsPanel } from '@/pages/Book/components/ProjectBackupsPanel';
import { AssemblyPanel } from '@/pages/ProjectDetail/components/AssemblyPanel';
import { APP_TOAST_EVENT } from '@/utils/toast';

const fetchProjectBackups = vi.fn();
vi.mock('@/api', () => ({ api: { fetchProjectBackups: (...a: unknown[]) => fetchProjectBackups(...a) } }));

describe('undo for backups and assembled audiobooks', () => {
  let toasts: any[];
  const onToast = (e: Event) => toasts.push((e as CustomEvent).detail);

  beforeEach(() => {
    toasts = [];
    window.addEventListener(APP_TOAST_EVENT, onToast);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchProjectBackups.mockResolvedValue([{ filename: 'b1.zip', comment: '', created_at: 1, size_bytes: 10, url: '/b1.zip' }]);
  });
  afterEach(() => {
    window.removeEventListener(APP_TOAST_EVENT, onToast);
    vi.useRealTimers();
  });

  const renderBackups = (onDeleteBackup = vi.fn().mockResolvedValue(true)) => {
    render(<ProjectBackupsPanel projectId="p" onSaveBackup={vi.fn()} onDeleteBackup={onDeleteBackup} onUpdateMetadata={vi.fn()} submitting={false} />);
    return onDeleteBackup;
  };

  it('backup: no confirm dialog; row hides; request fires only after the undo window', async () => {
    const onDeleteBackup = renderBackups();
    fireEvent.click(await screen.findByTitle('Delete'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('b1.zip')).not.toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
    expect(onDeleteBackup).not.toHaveBeenCalled();
    expect(screen.queryByText('b1.zip')).not.toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(onDeleteBackup).toHaveBeenCalledWith('b1.zip');
  });

  it('backup: Undo brings the row back and the request never goes out', async () => {
    const onDeleteBackup = renderBackups();
    fireEvent.click(await screen.findByTitle('Delete'));
    await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
    act(() => { toasts[0].action.onClick(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
    expect(onDeleteBackup).not.toHaveBeenCalled();
    expect(await screen.findByText('b1.zip')).toBeInTheDocument();
  });

  const audiobook = { filename: 'a1.mp3', title: 'A', created_at: 1, size_bytes: 1, duration_seconds: 1, url: '/a1.mp3' } as any;
  const renderAssembly = (onDelete = vi.fn().mockResolvedValue(true)) => {
    render(<AssemblyPanel availableAudiobooks={[audiobook]} onStartAssembly={vi.fn()} onDeleteAudiobook={onDelete}
      onUpdateMetadata={vi.fn()} formatLength={() => '1m'} formatFileSize={() => '1 KB'} formatRelativeTime={() => 'now'} />);
    return onDelete;
  };

  it('audiobook: row hides, request waits for the window, Undo cancels it', async () => {
    const onDelete = renderAssembly();
    fireEvent.click(screen.getByTitle('Delete'));
    expect(screen.queryByText('a1.mp3')).not.toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
    expect(onDelete).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(onDelete).toHaveBeenCalledWith('a1.mp3');
  });

  it('audiobook: Undo restores the row and never deletes', async () => {
    const onDelete = renderAssembly();
    fireEvent.click(screen.getByTitle('Delete'));
    expect(screen.queryByText('a1.mp3')).not.toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
    act(() => { toasts[0].action.onClick(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByText('a1.mp3')).toBeInTheDocument();
  });

  it('backup: a refused delete brings the row back with a red Try again toast', async () => {
    renderBackups(vi.fn().mockResolvedValue(false));
    fireEvent.click(await screen.findByTitle('Delete'));
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(await screen.findByText('b1.zip')).toBeInTheDocument();
    const failure = toasts.find((t) => t.message === "Couldn't delete backup b1.zip");
    expect(failure?.tone).toBe('error');
    expect(failure?.action?.label).toBe('Try again');
  });

  it('audiobook: a refused delete brings the row back with a red Try again toast', async () => {
    renderAssembly(vi.fn().mockResolvedValue(false));
    fireEvent.click(screen.getByTitle('Delete'));
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(screen.getByText('a1.mp3')).toBeInTheDocument();
    const failure = toasts.find((t) => t.message === "Couldn't delete a1.mp3");
    expect(failure?.tone).toBe('error');
    expect(failure?.action?.label).toBe('Try again');
  });

  it('audiobook: leaving the panel sends the delete at once, and a late Undo says it is too late', async () => {
    const onDelete = vi.fn().mockResolvedValue(true);
    const { unmount } = render(<AssemblyPanel availableAudiobooks={[audiobook]} onStartAssembly={vi.fn()} onDeleteAudiobook={onDelete}
      onUpdateMetadata={vi.fn()} formatLength={() => '1m'} formatFileSize={() => '1 KB'} formatRelativeTime={() => 'now'} />);
    fireEvent.click(screen.getByTitle('Delete'));
    unmount();
    expect(onDelete).toHaveBeenCalledWith('a1.mp3');
    act(() => { toasts[0].action.onClick(); });
    expect(toasts.some((t) => t.message === 'Too late to undo' && t.tone === 'error')).toBe(true);
  });
});
