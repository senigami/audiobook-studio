import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChapterTable } from '@/pages/Book/components/ChapterTable';
import * as playerBus from '@/store/playerBus';
import type { Chapter, Job } from '@/types';

// ConfirmModal uses AnimatePresence — mock just that so exit animations are synchronous.
vi.mock('@/components/overlays/ConfirmModal', async () => {
  const actual = await vi.importActual<typeof import('@/components/overlays/ConfirmModal')>('@/components/overlays/ConfirmModal');
  // Re-export but with a synchronous AnimatePresence substitute applied at the module boundary.
  // Easier: just provide a simplified ConfirmModal that renders directly (no animation).
  const { ConfirmModal: _orig, ...rest } = actual;
  const SyncConfirmModal = ({ isOpen, title, message, onConfirm, onCancel, confirmText, cancelText = 'Cancel' }: any) => {
    if (!isOpen) return null;
    return (
      <div role="dialog" aria-modal="true" aria-labelledby="confirm-modal-title">
        <h3 id="confirm-modal-title">{title}</h3>
        <p>{message}</p>
        <button type="button" onClick={onCancel}>{cancelText}</button>
        <button type="button" onClick={onConfirm}>{confirmText}</button>
      </div>
    );
  };
  return { ...rest, ConfirmModal: SyncConfirmModal };
});

// PredictiveProgressBar relies on internal timers — stub it so tests stay fast.
vi.mock('@/components/progress/PredictiveProgressBar/PredictiveProgressBar', () => ({
  PredictiveProgressBar: ({ dataTestId, status, state, label, showLabel }: { dataTestId?: string; status?: string; state?: string; label?: string; showLabel?: boolean }) => (
    <div
      data-testid={dataTestId ?? 'predictive-progress-bar'}
      data-status={status ?? ''}
      data-state={state ?? ''}
      data-label={label ?? ''}
      data-show-label={showLabel === false ? 'false' : 'true'}
    />
  ),
}));

const chapters: Chapter[] = [
  {
    id: 'chapter-b',
    project_id: 'book-1',
    title: 'Beta',
    text_content: 'Beta text',
    speaker_profile_name: null,
    sort_order: 1,
    audio_status: 'unprocessed',
    audio_file_path: null,
    text_last_modified: null,
    audio_generated_at: null,
    char_count: 100,
    word_count: 20,
    sent_count: 2,
    predicted_audio_length: 10,
    audio_length_seconds: 0,
    total_segments_count: 2,
    done_segments_count: 0,
  },
  {
    id: 'chapter-a',
    project_id: 'book-1',
    title: 'Alpha',
    text_content: 'Alpha text',
    speaker_profile_name: null,
    sort_order: 2,
    audio_status: 'done',
    audio_file_path: 'alpha.wav',
    text_last_modified: null,
    audio_generated_at: null,
    char_count: 50,
    word_count: 10,
    sent_count: 1,
    predicted_audio_length: 5,
    audio_length_seconds: 5,
    has_wav: true,
  },
];

beforeEach(() => {
  playerBus.resetPlayerBusForTests();
  vi.restoreAllMocks();
});

describe('ChapterTable', () => {
  it('renders lifecycle pills, supports rename, sort, selection, and menu actions', async () => {
    const onRenameChapter = vi.fn();
    const onReorder = vi.fn();
    const onSelectChapter = vi.fn();
    const onQueueChapter = vi.fn();
    const onResetAudio = vi.fn();
    const onDeleteChapter = vi.fn();
    const onExportSample = vi.fn();

    render(
      <ChapterTable
        chapters={chapters}
        jobs={{}}
        selectedChapterId="chapter-b"
        onSelectChapter={onSelectChapter}
        onReorder={onReorder}
        onRenameChapter={onRenameChapter}
        onQueueChapter={onQueueChapter}
        onResetAudio={onResetAudio}
        onDeleteChapter={onDeleteChapter}
        onExportSample={onExportSample}
      />,
    );

    const beta = screen.getByTestId('chapter-table-row-chapter-b');
    const alpha = screen.getByTestId('chapter-table-row-chapter-a');
    expect(within(beta).getByText('Not rendered')).toBeInTheDocument();
    expect(within(beta).getByText('20 words')).toBeInTheDocument();
    expect(within(alpha).getByText('Rendered')).toBeInTheDocument();
    expect(within(alpha).getByText('10 words · 5 sec')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sort A-Z' }));
    expect(onReorder).toHaveBeenCalledWith([chapters[1], chapters[0]]);

    fireEvent.click(screen.getByRole('button', { name: /Select Beta/i }));
    expect(onSelectChapter).toHaveBeenCalledWith('chapter-b');

    const betaRow = screen.getByTestId('chapter-table-row-chapter-b');

    // Render chapter: Beta has no audio and char_count < threshold, so fires directly.
    fireEvent.click(within(betaRow).getByRole('button', { name: 'More actions for Beta' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Render chapter' }));
    expect(onQueueChapter).toHaveBeenCalledWith(chapters[0]);

    // Reset Audio — must open a confirm modal first.
    fireEvent.click(within(betaRow).getByRole('button', { name: 'More actions for Beta' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reset Audio' }));
    // Confirm modal appears; confirm to fire the prop.
    const resetDialog = await screen.findByRole('dialog');
    expect(within(resetDialog).getByText('Reset Chapter Audio?')).toBeInTheDocument();
    fireEvent.click(within(resetDialog).getByRole('button', { name: 'Reset Audio' }));
    expect(onResetAudio).toHaveBeenCalledWith('chapter-b');

    // Delete Chapter — must open a confirm modal first.
    fireEvent.click(within(betaRow).getByRole('button', { name: 'More actions for Beta' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Chapter' }));
    const deleteDialog = await screen.findByRole('dialog');
    expect(within(deleteDialog).getByText('Delete Chapter?')).toBeInTheDocument();
    fireEvent.click(within(deleteDialog).getByRole('button', { name: 'Delete' }));
    expect(onDeleteChapter).toHaveBeenCalledWith('chapter-b');

    const alphaRow = screen.getByTestId('chapter-table-row-chapter-a');
    fireEvent.click(within(alphaRow).getByRole('button', { name: 'More actions for Alpha' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Export Video Sample' }));
    expect(onExportSample).toHaveBeenCalledWith(chapters[1]);
  });

  const renderTable = (overrides: Partial<React.ComponentProps<typeof ChapterTable>> = {}) => {
    const props = {
      chapters,
      jobs: {},
      selectedChapterId: null,
      onSelectChapter: vi.fn(),
      onReorder: vi.fn(),
      onRenameChapter: vi.fn(),
      onQueueChapter: vi.fn(),
      onResetAudio: vi.fn(),
      onDeleteChapter: vi.fn(),
      onExportSample: vi.fn(),
      onOpenChapter: vi.fn(),
      ...overrides,
    };
    render(<ChapterTable {...props} />);
    return { props, row: screen.getByTestId('chapter-table-row-chapter-b') };
  };

  it('marks no row as selected when rows open their chapter', () => {
    const { row } = renderTable({ selectedChapterId: 'chapter-b' });
    expect(row).not.toHaveClass('chapter-table__row--selected');
  });

  it('opens the chapter from anywhere on the row, the title included', () => {
    const { props, row } = renderTable();

    const targets = ['Beta', '20 words', 'Not rendered'].map((text) => within(row).getByText(text));
    targets.forEach((target) => fireEvent.click(target));

    expect(props.onOpenChapter).toHaveBeenCalledTimes(3);
    expect(within(row).queryByRole('textbox')).not.toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Open Beta' })).toHaveTextContent('Beta');
    expect(row.querySelector('button button')).toBeNull();
  });

  it('shows how much of a chapter is done on its orb, and the orb opens the chapter', () => {
    const partial = { ...chapters[0], total_segments_count: 4, done_segments_count: 1 };
    const { props, row } = renderTable({ chapters: [partial, chapters[1]] });

    fireEvent.click(within(row).getByRole('img', { name: /^25% of segments rendered/ }));
    expect(props.onOpenChapter).toHaveBeenCalledWith('chapter-b');
    expect(within(screen.getByTestId('chapter-table-row-chapter-a')).getByRole('img', { name: /^WAV rendered/ })).toBeInTheDocument();
  });

  it('keeps the orb beside the progress bar while a chapter renders', () => {
    const running = { id: 'job-1', project_id: 'book-1', chapter_id: 'chapter-b', status: 'running', progress: 0.4, created_at: 1 } as unknown as Job;
    const { row } = renderTable({ jobs: { 'job-1': running } });
    expect(within(row).getByRole('img', { name: /^Rendering/ })).toBeInTheDocument();
    expect(within(row).getByTestId('chapter-list-progress-bar-chapter-b')).toBeInTheDocument();
  });

  it('does not open the chapter from Play, the menu or the progress bar', async () => {
    const running = { id: 'job-1', project_id: 'book-1', chapter_id: 'chapter-b', status: 'running', progress: 0.4, created_at: 1 } as unknown as Job;
    const { props, row } = renderTable({ jobs: { 'job-1': running } });

    const controls = [
      screen.getByTestId('chapter-table-play-btn-chapter-a'),
      screen.getByTestId('chapter-list-progress-bar-chapter-b'),
      within(row).getByRole('button', { name: 'More actions for Beta' }),
    ];
    controls.forEach((control) => fireEvent.click(control));
    // While a render runs, only Rename is offered.
    expect(await screen.findByRole('button', { name: 'Rename' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Chapter' })).not.toBeInTheDocument();

    expect(props.onOpenChapter).not.toHaveBeenCalled();
  });

  const startRename = async (row: HTMLElement) => {
    fireEvent.click(within(row).getByRole('button', { name: 'More actions for Beta' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Rename' }));
    return within(row).findByRole('textbox', { name: 'Chapter name' });
  };

  it('renames from the menu on Enter and returns focus to the menu button', async () => {
    const { props, row } = renderTable();
    const input = await startRename(row);

    fireEvent.click(input);
    fireEvent.change(input, { target: { value: 'Beta Updated' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(props.onRenameChapter).toHaveBeenCalledTimes(1);
    expect(props.onRenameChapter).toHaveBeenCalledWith('chapter-b', 'Beta Updated');
    await waitFor(() => expect(within(row).getByRole('button', { name: 'More actions for Beta' })).toHaveFocus());
    expect(props.onOpenChapter).not.toHaveBeenCalled();
  });

  it('saves a rename when the box loses focus and drops it on Escape', async () => {
    const { props, row } = renderTable();
    let input = await startRename(row);
    fireEvent.change(input, { target: { value: 'Dropped' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(props.onRenameChapter).not.toHaveBeenCalled();

    input = await startRename(row);
    fireEvent.change(input, { target: { value: 'Kept' } });
    fireEvent.blur(input);
    expect(props.onRenameChapter).toHaveBeenCalledWith('chapter-b', 'Kept');
    expect(props.onOpenChapter).not.toHaveBeenCalled();
  });

  // ---------------------------------------------------------------------------
  // RST-1: per-row live progress bar
  // ---------------------------------------------------------------------------
  it('RST-1: shows PredictiveProgressBar in the row while a job is active', () => {
    const activeJob: Job = {
      id: 'job-1',
      project_id: 'book-1',
      chapter_id: 'chapter-b',
      status: 'running',
      progress: 0.45,
      created_at: 1000,
      started_at: 1001,
    } as unknown as Job;

    render(
      <ChapterTable
        chapters={chapters}
        jobs={{ 'job-1': activeJob }}
        selectedChapterId={null}
        onSelectChapter={vi.fn()}
        onReorder={vi.fn()}
        onRenameChapter={vi.fn()}
        onQueueChapter={vi.fn()}
        onResetAudio={vi.fn()}
        onDeleteChapter={vi.fn()}
        onExportSample={vi.fn()}
      />,
    );

    // The progress bar appears in the row for chapter-b (which has the active job).
    // The component passes dataTestId={`chapter-list-progress-bar-${chapter.id}`}.
    expect(
      screen.getByTestId('chapter-list-progress-bar-chapter-b'),
    ).toBeInTheDocument();

    // The chapter-a row has no active job — no progress bar there.
    expect(
      screen.queryByTestId('chapter-list-progress-bar-chapter-a'),
    ).not.toBeInTheDocument();
  });

  it('gives a waiting job the same progress bar label, state and status as a queued job', () => {
    const makeJob = (status: string): Job => ({
      id: `job-${status}`,
      project_id: 'book-1',
      chapter_id: 'chapter-b',
      status,
      progress: 0,
      created_at: 1000,
    } as unknown as Job);
    const renderWith = (job: Job) => render(
      <ChapterTable
        chapters={chapters}
        jobs={{ [job.id]: job }}
        selectedChapterId={null}
        onSelectChapter={vi.fn()}
        onReorder={vi.fn()}
        onRenameChapter={vi.fn()}
        onQueueChapter={vi.fn()}
        onResetAudio={vi.fn()}
        onDeleteChapter={vi.fn()}
        onExportSample={vi.fn()}
      />,
    );

    const first = renderWith(makeJob('queued'));
    const queuedBar = screen.getByTestId('chapter-list-progress-bar-chapter-b');
    const expected = {
      label: queuedBar.getAttribute('data-label'),
      state: queuedBar.getAttribute('data-state'),
      status: queuedBar.getAttribute('data-status'),
    };
    first.unmount();

    renderWith(makeJob('waiting_for_resources'));
    const waitingBar = screen.getByTestId('chapter-list-progress-bar-chapter-b');
    expect(waitingBar.getAttribute('data-label')).not.toContain('waiting_for_resources');
    expect(waitingBar.getAttribute('data-label')).toBe(expected.label);
    expect(waitingBar.getAttribute('data-state')).toBe(expected.state);
    expect(waitingBar.getAttribute('data-status')).toBe(expected.status);
  });

  it.each(['queued', 'waiting_for_resources'])('shows one status word for a %s job, not a second lowercase label', (status) => {
    const job = { id: 'job-1', project_id: 'book-1', chapter_id: 'chapter-b', status, progress: 0, created_at: 1000 } as unknown as Job;
    render(
      <ChapterTable
        chapters={chapters}
        jobs={{ [job.id]: job }}
        selectedChapterId={null}
        onSelectChapter={vi.fn()}
        onReorder={vi.fn()}
        onRenameChapter={vi.fn()}
        onQueueChapter={vi.fn()}
        onResetAudio={vi.fn()}
        onDeleteChapter={vi.fn()}
        onExportSample={vi.fn()}
      />,
    );
    expect(screen.getByTestId('chapter-list-progress-bar-chapter-b').getAttribute('data-show-label')).toBe('false');
  });

  it('keeps the bar label for a running job', () => {
    const job = { id: 'job-1', project_id: 'book-1', chapter_id: 'chapter-b', status: 'running', progress: 0.2, created_at: 1000 } as unknown as Job;
    render(
      <ChapterTable
        chapters={chapters}
        jobs={{ [job.id]: job }}
        selectedChapterId={null}
        onSelectChapter={vi.fn()}
        onReorder={vi.fn()}
        onRenameChapter={vi.fn()}
        onQueueChapter={vi.fn()}
        onResetAudio={vi.fn()}
        onDeleteChapter={vi.fn()}
        onExportSample={vi.fn()}
      />,
    );
    expect(screen.getByTestId('chapter-list-progress-bar-chapter-b').getAttribute('data-show-label')).toBe('true');
  });

  it.each([
    ['running', 'Processing...'],
    ['preparing', 'Preparing...'],
    ['finalizing', 'Finalizing...'],
  ])('labels a %s job in the queue row\'s words, not the raw status (#770)', (status, label) => {
    const job = { id: 'job-1', project_id: 'book-1', chapter_id: 'chapter-b', status, progress: 0.2, created_at: 1000 } as unknown as Job;
    render(
      <ChapterTable
        chapters={chapters}
        jobs={{ [job.id]: job }}
        selectedChapterId={null}
        onSelectChapter={vi.fn()}
        onReorder={vi.fn()}
        onRenameChapter={vi.fn()}
        onQueueChapter={vi.fn()}
        onResetAudio={vi.fn()}
        onDeleteChapter={vi.fn()}
        onExportSample={vi.fn()}
      />,
    );
    const bar = screen.getByTestId('chapter-list-progress-bar-chapter-b');
    expect(bar.getAttribute('data-label')).toBe(label);
    expect(bar.getAttribute('data-status')).toBe(status);
  });

  it('says "Ready to stitch", as the ring does, when every line is rendered and only the chapter file is missing (#778)', () => {
    const linesReady: Chapter = { ...chapters[0], total_segments_count: 2, done_segments_count: 2 };
    const partly: Chapter = { ...chapters[0], id: 'chapter-c', title: 'Gamma', total_segments_count: 2, done_segments_count: 1 };
    render(
      <ChapterTable
        chapters={[linesReady, partly]}
        jobs={{}}
        selectedChapterId={null}
        onSelectChapter={vi.fn()}
        onReorder={vi.fn()}
        onRenameChapter={vi.fn()}
        onQueueChapter={vi.fn()}
        onResetAudio={vi.fn()}
        onDeleteChapter={vi.fn()}
        onExportSample={vi.fn()}
      />,
    );
    const ready = screen.getByTestId('chapter-table-row-chapter-b');
    expect(within(ready).getByRole('img')).toHaveAccessibleName('All segments rendered. Ready to stitch final audio.');
    expect(within(ready).getByText('Ready to stitch')).toBeInTheDocument();
    expect(ready).not.toHaveTextContent('Not rendered');
    expect(within(screen.getByTestId('chapter-table-row-chapter-c')).getByText('Not rendered')).toBeInTheDocument();
  });

  // ---------------------------------------------------------------------------
  // RST-2: play button drives global player
  // ---------------------------------------------------------------------------
  it('RST-2: play button calls playerBus.loadAndPlay for a rendered chapter', () => {
    const loadAndPlaySpy = vi.spyOn(playerBus, 'loadAndPlay');

    render(
      <ChapterTable
        chapters={chapters}
        jobs={{}}
        selectedChapterId={null}
        onSelectChapter={vi.fn()}
        onReorder={vi.fn()}
        onRenameChapter={vi.fn()}
        onQueueChapter={vi.fn()}
        onResetAudio={vi.fn()}
        onDeleteChapter={vi.fn()}
        onExportSample={vi.fn()}
      />,
    );

    // Alpha has audio — its play button should be present.
    const alphaRow = screen.getByTestId('chapter-table-row-chapter-a');
    const playBtn = within(alphaRow).getByRole('button', { name: 'Play chapter audio: Alpha' });
    fireEvent.click(playBtn);

    expect(loadAndPlaySpy).toHaveBeenCalledWith({
      scope: 'chapter',
      title: 'Alpha',
      subtitle: 'Chapter 2',
      audioUrl: `/api/projects/book-1/chapters/chapter-a/assets/audio?filename=${encodeURIComponent('alpha.wav')}`,
    });
  });

  // ---------------------------------------------------------------------------
  // RST-3: download audio menu item
  // ---------------------------------------------------------------------------
  it('RST-3: Download Audio menu item is present for a rendered chapter and uses the correct URL', async () => {
    // Spy on document.createElement to intercept the anchor click.
    const mockClick = vi.fn();
    // Capture the original BEFORE spying to avoid infinite recursion.
    const originalCreateElement = document.createElement.bind(document);
    const mockCreateElement = vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag === 'a') {
        return {
          href: '',
          download: '',
          click: mockClick,
        } as unknown as HTMLAnchorElement;
      }
      return originalCreateElement(tag) as HTMLElement;
    });

    render(
      <ChapterTable
        chapters={chapters}
        jobs={{}}
        selectedChapterId={null}
        onSelectChapter={vi.fn()}
        onReorder={vi.fn()}
        onRenameChapter={vi.fn()}
        onQueueChapter={vi.fn()}
        onResetAudio={vi.fn()}
        onDeleteChapter={vi.fn()}
        onExportSample={vi.fn()}
      />,
    );

    const alphaRow = screen.getByTestId('chapter-table-row-chapter-a');
    fireEvent.click(within(alphaRow).getByRole('button', { name: 'More actions for Alpha' }));
    const downloadBtn = await screen.findByRole('button', { name: 'Download Audio' });
    expect(downloadBtn).toBeInTheDocument();
    fireEvent.click(downloadBtn);

    expect(mockClick).toHaveBeenCalled();
    const createdAnchor = mockCreateElement.mock.results.find(r => r.type === 'return' && (r.value as any)?.click === mockClick)?.value as any;
    expect(createdAnchor.href).toContain('/api/projects/book-1/chapters/chapter-a/assets/audio?filename=alpha.wav');
    expect(createdAnchor.download).toBe('Alpha.wav');

    mockCreateElement.mockRestore();
  });

  // ---------------------------------------------------------------------------
  // RST-4: destructive-action confirm guards
  // ---------------------------------------------------------------------------
  it('RST-4: queuing a fully-rendered chapter opens a Rebuild confirm before firing', async () => {
    const onQueueChapter = vi.fn();

    render(
      <ChapterTable
        chapters={chapters}
        jobs={{}}
        selectedChapterId={null}
        onSelectChapter={vi.fn()}
        onReorder={vi.fn()}
        onRenameChapter={vi.fn()}
        onQueueChapter={onQueueChapter}
        onResetAudio={vi.fn()}
        onDeleteChapter={vi.fn()}
        onExportSample={vi.fn()}
      />,
    );

    // Alpha is fully rendered (has_wav: true).
    const alphaRow = screen.getByTestId('chapter-table-row-chapter-a');
    fireEvent.click(within(alphaRow).getByRole('button', { name: 'More actions for Alpha' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Render chapter' }));

    // Prop must NOT fire yet — modal must appear first.
    expect(onQueueChapter).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Render this chapter again?')).toBeInTheDocument();

    // Confirm → prop fires.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Render again' }));
    // The confirm promises to overwrite the render, so it must ask for a rebuild.
    expect(onQueueChapter).toHaveBeenCalledWith(chapters[1], { rebuild: true });
  });

  it('offers Render changes on a changed chapter that still has rendered lines, and queues it with no rebuild', async () => {
    const onQueueChapter = vi.fn();
    const changed: Chapter = {
      ...chapters[1], id: 'chapter-changed', title: 'Changed', text_last_modified: 200, audio_generated_at: 100, done_segments_count: 3,
    };
    const emptied: Chapter = { ...changed, id: 'chapter-emptied', title: 'Emptied', done_segments_count: 0 };
    render(
      <ChapterTable
        chapters={[changed, emptied, chapters[1]]}
        jobs={{}}
        onSelectChapter={vi.fn()}
        onReorder={vi.fn()}
        onRenameChapter={vi.fn()}
        onQueueChapter={onQueueChapter}
        onResetAudio={vi.fn()}
        onDeleteChapter={vi.fn()}
        onExportSample={vi.fn()}
      />,
    );

    // A rendered chapter whose text has not changed, and one with no audio left, get no such entry.
    for (const title of ['Alpha', 'Emptied']) {
      const trigger = screen.getByRole('button', { name: `More actions for ${title}` });
      fireEvent.click(trigger);
      expect(await screen.findByRole('button', { name: 'Render chapter' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Render changes' })).toBeNull();
      fireEvent.click(trigger);
    }

    fireEvent.click(screen.getByRole('button', { name: 'More actions for Changed' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Render changes' }));

    expect(onQueueChapter).toHaveBeenCalledTimes(1);
    expect(onQueueChapter).toHaveBeenCalledWith(changed);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('RST-4: queuing a large chapter opens a size-warning confirm before firing', async () => {
    const largeChapter: Chapter = {
      ...chapters[0],
      id: 'chapter-large',
      char_count: 60_000,
    };
    const onQueueChapter = vi.fn();

    render(
      <ChapterTable
        chapters={[largeChapter]}
        jobs={{}}
        selectedChapterId={null}
        onSelectChapter={vi.fn()}
        onReorder={vi.fn()}
        onRenameChapter={vi.fn()}
        onQueueChapter={onQueueChapter}
        onResetAudio={vi.fn()}
        onDeleteChapter={vi.fn()}
        onExportSample={vi.fn()}
      />,
    );

    const row = screen.getByTestId('chapter-table-row-chapter-large');
    fireEvent.click(within(row).getByRole('button', { name: 'More actions for Beta' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Render chapter' }));

    expect(onQueueChapter).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Large Chapter')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Queue Anyway' }));
    expect(onQueueChapter).toHaveBeenCalledWith(largeChapter);
  });

  it('RST-4: cancelling the rebuild confirm does not fire onQueueChapter', async () => {
    const onQueueChapter = vi.fn();

    render(
      <ChapterTable
        chapters={chapters}
        jobs={{}}
        selectedChapterId={null}
        onSelectChapter={vi.fn()}
        onReorder={vi.fn()}
        onRenameChapter={vi.fn()}
        onQueueChapter={onQueueChapter}
        onResetAudio={vi.fn()}
        onDeleteChapter={vi.fn()}
        onExportSample={vi.fn()}
      />,
    );

    const alphaRow = screen.getByTestId('chapter-table-row-chapter-a');
    fireEvent.click(within(alphaRow).getByRole('button', { name: 'More actions for Alpha' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Render chapter' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onQueueChapter).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('RST-4: Reset Audio opens confirm modal; cancel does not fire onResetAudio', async () => {
    const onResetAudio = vi.fn();

    render(
      <ChapterTable
        chapters={chapters}
        jobs={{}}
        selectedChapterId={null}
        onSelectChapter={vi.fn()}
        onReorder={vi.fn()}
        onRenameChapter={vi.fn()}
        onQueueChapter={vi.fn()}
        onResetAudio={onResetAudio}
        onDeleteChapter={vi.fn()}
        onExportSample={vi.fn()}
      />,
    );

    const betaRow = screen.getByTestId('chapter-table-row-chapter-b');
    fireEvent.click(within(betaRow).getByRole('button', { name: 'More actions for Beta' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reset Audio' }));

    expect(onResetAudio).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Reset Chapter Audio?')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onResetAudio).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('RST-4: Delete Chapter opens confirm modal; cancel does not fire onDeleteChapter', async () => {
    const onDeleteChapter = vi.fn();

    render(
      <ChapterTable
        chapters={chapters}
        jobs={{}}
        selectedChapterId={null}
        onSelectChapter={vi.fn()}
        onReorder={vi.fn()}
        onRenameChapter={vi.fn()}
        onQueueChapter={vi.fn()}
        onResetAudio={vi.fn()}
        onDeleteChapter={onDeleteChapter}
        onExportSample={vi.fn()}
      />,
    );

    const betaRow = screen.getByTestId('chapter-table-row-chapter-b');
    fireEvent.click(within(betaRow).getByRole('button', { name: 'More actions for Beta' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Chapter' }));

    expect(onDeleteChapter).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Delete Chapter?')).toBeInTheDocument();
    // The delete waits out an Undo window, so the copy must not say it is final (#521).
    expect(within(dialog).getByText(/You can undo for a few seconds\./)).toBeInTheDocument();
    expect(within(dialog).queryByText(/cannot be undone/i)).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onDeleteChapter).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('goes from the progress bar to "Rendered" without reading "Not rendered" in between', () => {
    const job = (status: string) => ({ 'job-1': { id: 'job-1', project_id: 'book-1', chapter_id: 'chapter-b', status, created_at: 1 } as unknown as Job });
    const unrendered = chapters.map((chapter) => (chapter.id === 'chapter-b'
      ? { ...chapter, audio_status: 'unprocessed', has_wav: false, has_mp3: false, has_m4a: false, audio_file_path: null, audio_generated_at: null }
      : chapter)) as Chapter[];
    const props = {
      selectedChapterId: null, onSelectChapter: vi.fn(), onReorder: vi.fn(), onRenameChapter: vi.fn(),
      onQueueChapter: vi.fn(), onResetAudio: vi.fn(), onDeleteChapter: vi.fn(), onExportSample: vi.fn(),
    };
    const { rerender } = render(<ChapterTable {...props} chapters={unrendered} jobs={job('running')} />);
    const row = () => screen.getByTestId('chapter-table-row-chapter-b');

    rerender(<ChapterTable {...props} chapters={unrendered} jobs={job('done')} />);
    expect(row()).toHaveTextContent('Rendered');
    expect(row()).not.toHaveTextContent('Not rendered');
    expect(within(row()).getByRole('img', { name: 'WAV rendered (in sync)' })).toBeInTheDocument();

    // A reload that brings the same data keeps the finished state.
    rerender(<ChapterTable {...props} chapters={unrendered.map((chapter) => ({ ...chapter }))} jobs={job('done')} />);
    expect(row()).not.toHaveTextContent('Not rendered');

    // The chapter's own data wins once it changes.
    const reset = unrendered.map((chapter) => ({ ...chapter, text_last_modified: 99 }));
    rerender(<ChapterTable {...props} chapters={reset} jobs={job('done')} />);
    expect(row()).toHaveTextContent('Not rendered');
  });
});
