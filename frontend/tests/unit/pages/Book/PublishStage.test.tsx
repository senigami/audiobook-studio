import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { PublishStage } from '@/pages/Book/stages/PublishStage';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import type { Audiobook, Chapter, Job, Project } from '@/types';
import { BACKEND_JOB_SHAPES } from '../../../helpers/jobKindShapes';

vi.mock('@/api', () => ({
  api: {
    fetchProjectBackups: vi.fn(),
    getProjectFinishing: vi.fn().mockRejectedValue(new Error('not under test')),
  },
}));

vi.mock('@/pages/Book/BookDataContext', () => ({
  useBookDataContext: vi.fn(),
}));

vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  },
  AnimatePresence: ({ children }: any) => <>{children}</>,
}));

const project: Project = {
  id: 'book-1',
  name: 'Book One',
  series: 'Series One',
  series_position: null,
  author: 'Author One',
  speaker_profile_name: null,
  cover_image_path: null,
  created_at: 1_700_000_000,
  updated_at: 1_700_000_000,
};

function makeChapter(overrides: Partial<Chapter>): Chapter {
  return {
    id: 'chapter-1',
    project_id: 'book-1',
    title: 'Chapter One',
    text_content: '',
    speaker_profile_name: null,
    sort_order: 1,
    audio_status: 'unprocessed',
    audio_file_path: null,
    text_last_modified: null,
    audio_generated_at: null,
    char_count: 0,
    word_count: 0,
    sent_count: 0,
    predicted_audio_length: 0,
    audio_length_seconds: 0,
    ...overrides,
  };
}

const audiobook: Audiobook = {
  filename: 'book-one.mp3',
  title: 'Book One Assembly',
  cover_url: null,
  url: '/downloads/book-one.mp3',
  created_at: 1_700_000_000,
  duration_seconds: 120,
  size_bytes: 2048,
  description: 'Final pass',
};

const assemblyJob: Job = {
  id: 'assembly-job',
  engine: 'audiobook',
  kind: 'assembly',
  chapter_file: '',
  status: 'running',
  created_at: 1,
  project_id: 'book-1',
  safe_mode: false,
  make_mp3: true,
  progress: 0.4,
  warning_count: 0,
};

describe('PublishStage', () => {
  const handleAssembleProject = vi.fn().mockResolvedValue({ ok: true });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.fetchProjectBackups).mockResolvedValue([]);
    vi.mocked(useBookDataContext).mockReturnValue({
      actions: {
        handleAssembleProject,
        handleDeleteAudiobook: vi.fn(),
        handleUpdateAudiobookMetadata: vi.fn().mockResolvedValue(true),
        handleSaveBackup: vi.fn().mockResolvedValue(true),
        handleDeleteBackup: vi.fn().mockResolvedValue(true),
        handleUpdateBackupMetadata: vi.fn().mockResolvedValue(true),
        handleUpdateProject: vi.fn().mockResolvedValue(true),
        submitting: false,
      },
      availableAudiobooks: [audiobook],
      chapters: [
        makeChapter({ id: 'rendered', title: 'Rendered Chapter', audio_status: 'done' }),
        makeChapter({ id: 'draft', title: 'Draft Chapter', audio_status: 'unprocessed' }),
      ],
      jobs: { [assemblyJob.id]: assemblyJob },
      project,
      totalPredicted: 180,
      totalRuntime: 120,
    } as any);
  });

  it('switches AssemblyPanel into rendered-only selection mode and confirms selected chapters', async () => {
    render(<PublishStage />);

    fireEvent.click(screen.getByRole('button', { name: /Assemble Project/i }));

    const picker = await screen.findByRole('region', { name: 'Assembly chapter selection' });
    const checkboxes = within(picker).getAllByRole('checkbox');
    expect(checkboxes[0]).toBeChecked();
    expect(checkboxes[1]).toBeDisabled();

    fireEvent.click(within(picker).getByRole('button', { name: 'Confirm Assembly' }));

    expect(handleAssembleProject).toHaveBeenCalledWith(['rendered'], []);
    expect(await screen.findByRole('button', { name: /Assemble Project/i })).toBeInTheDocument();
  });

  describe('changed chapters (#575)', () => {
    const changed = { audio_status: 'unprocessed' as const, audio_file_path: 'chapter.wav', audio_generated_at: 10, text_last_modified: 20 };
    const open = async (chapters: Chapter[]) => {
      vi.mocked(useBookDataContext).mockReturnValue({ ...vi.mocked(useBookDataContext)(), chapters } as any);
      const view = render(<PublishStage />);
      fireEvent.click(screen.getByRole('button', { name: /Assemble Project/i }));
      const picker = await screen.findByRole('region', { name: 'Assembly chapter selection' });
      return { picker, confirm: within(picker).getByRole('button', { name: 'Confirm Assembly' }), ...view };
    };
    const salt = makeChapter({ id: 'salt', title: 'Salt and Iron', audio_status: 'done' });
    const road = makeChapter({ id: 'road', title: 'The Long Road', ...changed });

    it('starts a changed chapter unticked and sends it as accepted once ticked', async () => {
      const { picker, confirm } = await open([salt, road]);
      const [saltBox, roadBox] = within(picker).getAllByRole('checkbox');
      expect(saltBox).toBeChecked();
      expect(roadBox).not.toBeChecked();

      const selectAll = within(picker).getByRole('button', { name: /Select all rendered/i });
      fireEvent.click(roadBox);
      // Select all rendered leaves the changed chapter as the person set it.
      fireEvent.click(selectAll);
      expect(saltBox).not.toBeChecked();
      expect(roadBox).toBeChecked();
      fireEvent.click(selectAll);

      fireEvent.click(confirm);
      const [ids, accepted] = handleAssembleProject.mock.calls[0];
      expect([...ids].sort()).toEqual(['road', 'salt']);
      expect(accepted).toEqual(['road']);
      await waitFor(() => expect(picker).not.toBeInTheDocument());
    });

    it('asks about a chapter that changed after the list opened, and never accepts it by itself', async () => {
      handleAssembleProject.mockResolvedValueOnce({ ok: false, staleChapters: [{ id: 'salt', title: 'Salt and Iron' }] });
      const { picker, confirm, rerender } = await open([salt, road]);
      vi.mocked(useBookDataContext).mockReturnValue({
        ...vi.mocked(useBookDataContext)(), chapters: [{ ...salt, ...changed }, road],
      } as any);
      rerender(<PublishStage />);

      fireEvent.click(confirm);
      expect(handleAssembleProject).toHaveBeenLastCalledWith(['salt'], []);
      const dialog = await screen.findByRole('dialog', { name: '“Salt and Iron” changed after it was rendered.' });
      expect(within(dialog).getByText('The audiobook would use its old audio.')).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Use Old Audio' }));
      expect(handleAssembleProject).toHaveBeenLastCalledWith(['salt'], ['salt']);
      await waitFor(() => expect(picker).not.toBeInTheDocument());
    });

    it('keeps the list and its ticks when the dialog is cancelled, and names several chapters', async () => {
      handleAssembleProject.mockResolvedValueOnce({
        ok: false, staleChapters: [{ id: 'salt', title: 'Salt and Iron' }, { id: 'road', title: 'The Long Road' }],
      });
      const { picker, confirm } = await open([salt, road]);
      fireEvent.click(confirm);
      const dialog = await screen.findByRole('dialog', { name: '2 chapters changed after they were rendered.' });
      expect(within(dialog).getByText('The audiobook would use the old audio for “Salt and Iron” and “The Long Road”.')).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      expect(handleAssembleProject).toHaveBeenCalledTimes(1);
      expect(within(picker).getAllByRole('checkbox')[0]).toBeChecked();
    });

    it('ignores a late refusal once the list was cancelled and opened again', async () => {
      let refuse!: (value: unknown) => void;
      handleAssembleProject.mockReturnValueOnce(new Promise((resolve) => { refuse = resolve; }));
      const { picker, confirm } = await open([salt, road]);
      const cancel = within(picker).getByRole('button', { name: 'Cancel' });
      fireEvent.click(confirm);
      fireEvent.click(cancel);
      fireEvent.click(await screen.findByRole('button', { name: /Assemble Project/i }));
      await screen.findByRole('region', { name: 'Assembly chapter selection' });

      await act(async () => { refuse({ ok: false, staleChapters: [{ id: 'salt', title: 'Salt and Iron' }] }); });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Assembly chapter selection' })).toBeInTheDocument();
    });

    it('leaves out a ticked chapter that is no longer in the book', async () => {
      const { confirm, rerender } = await open([salt, makeChapter({ id: 'gone', title: 'Gone', audio_status: 'done' })]);
      vi.mocked(useBookDataContext).mockReturnValue({ ...vi.mocked(useBookDataContext)(), chapters: [salt] } as any);
      rerender(<PublishStage />);
      fireEvent.click(confirm);
      expect(handleAssembleProject).toHaveBeenCalledWith(['salt'], []);
      await screen.findByRole('button', { name: /Assemble Project/i });
    });

    it('stays on the list when the assembly is refused for another reason', async () => {
      handleAssembleProject.mockResolvedValueOnce({ ok: false });
      const { picker, confirm } = await open([salt]);
      await act(async () => { fireEvent.click(confirm); });
      expect(picker).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  // #610: focus moves into the picker when it opens and back to the opener when it closes.
  it('moves focus into the chapter picker and back to Assemble Project on Cancel', async () => {
    render(<PublishStage />);
    fireEvent.click(screen.getByRole('button', { name: /Assemble Project/i }));

    const picker = await screen.findByRole('region', { name: 'Assembly chapter selection' });
    expect(within(picker).getByRole('button', { name: /Select all rendered/i })).toHaveFocus();

    fireEvent.click(within(picker).getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('button', { name: /Assemble Project/i })).toHaveFocus();
  });

  it('names the Download and Delete icon buttons with aria-label', () => {
    render(<PublishStage />);
    const name = audiobook.title || audiobook.filename;
    expect(screen.getByRole('button', { name: `Download ${name}` })).toHaveAttribute('aria-label', `Download ${name}`);
    expect(screen.getByRole('button', { name: `Delete ${name}` })).toHaveAttribute('aria-label', `Delete ${name}`);
  });
  // #337: the assembly progress card follows the job kind. Pinned for every
  // engine/kind pair the backend sends; only the book assembly shows it.
  describe('assembly progress by job kind (#337)', () => {
    const renderWithJob = (job: Partial<Job>) => {
      vi.mocked(useBookDataContext).mockReturnValue({
        ...vi.mocked(useBookDataContext)(),
        jobs: { 'job-k': { ...assemblyJob, id: 'job-k', ...job } },
      } as any);
      render(<PublishStage />);
    };

    it.each(BACKEND_JOB_SHAPES)('$label shows the assembly card the same as before', ({ engine, kind }) => {
      renderWithJob({ engine, kind });
      if (kind === 'assembly') {
        expect(screen.getByText('Assembling Book One...')).toBeInTheDocument();
        expect(screen.getByText('40%')).toBeInTheDocument();
      } else {
        expect(screen.queryByText('Assembling Book One...')).toBeNull();
      }
    });

    it.each([
      ['failed', /Couldn’t assemble the book/, true],
      ['cancelled', /assembled successfully/, false],
    ] as const)('shows the latest assembly when it %s after an earlier success', (status, text, shown) => {
      const done: Job = { ...assemblyJob, id: 'old', status: 'done', created_at: 1 };
      vi.mocked(useBookDataContext).mockReturnValue({
        ...vi.mocked(useBookDataContext)(),
        jobs: { old: done, latest: { ...assemblyJob, id: 'latest', status, created_at: 2 } },
      } as any);
      render(<PublishStage />);
      expect(screen.queryAllByText(text)).toHaveLength(shown ? 1 : 0);
      expect(screen.queryByText(/assembled successfully/)).toBeNull();
    });

    it('decides on kind, not on an engine id', () => {
      renderWithJob({ engine: 'xtts', kind: 'assembly' });
      expect(screen.getByText('Assembling Book One...')).toBeInTheDocument();
    });

    it('does not show a job without a kind as the assembly', () => {
      renderWithJob({ engine: 'audiobook', kind: undefined });
      expect(screen.queryByText('Assembling Book One...')).toBeNull();
    });
  });
});
