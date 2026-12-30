/**
 * Tests for the Chapter Workspace surface (Phase 2).
 *
 * Covers:
 * - Director's Console renders as the workspace body.
 * - Chapter-switcher dropdown (Contents ▾) opens and lets you jump to a chapter.
 * - Prev/Next buttons navigate to adjacent chapters.
 * - Back button returns to /contents.
 * - setLastChapter is called on mount so the chapter persists across visits.
 * - Lexicon, chosen from the toolbar's More menu, opens/closes in the inspector.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { BookLayout } from '@/pages/Book';

// ── API mock ──────────────────────────────────────────────────────────────────
vi.mock('@/api', () => ({
  api: {
    fetchScriptView: vi.fn(() => Promise.resolve({ spans: [] })),
    fetchProject: vi.fn(),
    fetchChapters: vi.fn(),
    fetchCharacters: vi.fn(),
    fetchProjectAudiobooks: vi.fn(),
    fetchProjectBackups: vi.fn(),
  },
}));

// ── Stage stubs — keep workspace tests focused on navigation shell ─────────
vi.mock('@/pages/Book/components/ChapterTextPanel', () => ({
  ChapterTextPanel: () => <section aria-label="Chapter preview" />,
}));

vi.mock('@/pages/Book/components/ChapterTable', () => ({
  ChapterTable: () => <section aria-label="Manuscript chapters" />,
}));

// ── LexiconPanel stub — keep workspace tests focused on toggle behaviour ───
vi.mock('@/pages/Book/components/LexiconPanel', () => ({
  LexiconPanel: ({ projectId }: { projectId: string }) => (
    <div data-testid="lexicon-panel-stub" data-project-id={projectId}>Lexicon panel</div>
  ),
}));

// CastTool's body is a real port of StudioStage.tsx that pulls in the full
// studio data chain (useStudioChapter/useChapterEditor/useRenderGroups) —
// these workspace-navigation tests only need the Director's Console shell,
// not Cast's internals (covered by CastTool/CastTool.test.tsx), so stub it.
vi.mock('@/pages/ChapterEditor/components/DirectorsConsole/CastTool', () => ({
  CastTool: {
    id: 'cast',
    label: 'Cast',
    icon: (props: any) => <svg data-testid="cast-icon-stub" {...props} />,
    component: () => <div data-testid="cast-tool-stub">Cast tool</div>,
    shortcut: 'V',
    demoPlaceholder: false,
  },
}));

// ── Helpers ───────────────────────────────────────────────────────────────────
const THREE_CHAPTERS = [
  {
    id: 'c1', project_id: 'book-1', title: 'Chapter One', text_content: '',
    speaker_profile_name: null, sort_order: 0, audio_status: 'unprocessed',
    audio_file_path: null, text_last_modified: null, audio_generated_at: null,
    char_count: 50, word_count: 10, sent_count: 2, predicted_audio_length: 5,
    audio_length_seconds: 0, total_segments_count: 0, done_segments_count: 0,
  },
  {
    id: 'c2', project_id: 'book-1', title: 'Chapter Two', text_content: '',
    speaker_profile_name: null, sort_order: 1, audio_status: 'unprocessed',
    audio_file_path: null, text_last_modified: null, audio_generated_at: null,
    char_count: 60, word_count: 12, sent_count: 3, predicted_audio_length: 6,
    audio_length_seconds: 0, total_segments_count: 0, done_segments_count: 0,
  },
  {
    id: 'c3', project_id: 'book-1', title: 'Chapter Three', text_content: '',
    speaker_profile_name: null, sort_order: 2, audio_status: 'unprocessed',
    audio_file_path: null, text_last_modified: null, audio_generated_at: null,
    char_count: 40, word_count: 8, sent_count: 2, predicted_audio_length: 4,
    audio_length_seconds: 0, total_segments_count: 0, done_segments_count: 0,
  },
] as any[];

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="pathname">{location.pathname}</div>;
}

function renderWorkspaceRoute(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <LocationProbe />
      <Routes>
        <Route path="/book/:bookId/:stage" element={<BookLayout />} />
        <Route path="/book/:bookId/chapter/:chapterId" element={<BookLayout />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ChapterWorkspace', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(api.fetchProject).mockResolvedValue({
      id: 'book-1', name: 'Book One', series: null, author: null,
      speaker_profile_name: null, cover_image_path: null, created_at: 1, updated_at: 1,
    });
    vi.mocked(api.fetchChapters).mockResolvedValue(THREE_CHAPTERS);
    vi.mocked(api.fetchCharacters).mockResolvedValue([]);
    vi.mocked(api.fetchProjectAudiobooks).mockResolvedValue([]);
    vi.mocked(api.fetchProjectBackups).mockResolvedValue([]);
  });

  afterEach(() => {
    localStorage.clear();
  });

  // ── Back navigation ─────────────────────────────────────────────────────────

  // ── Director's Console ──────────────────────────────────────────────────────

  // ── Embedded read-along reader (synced-reader plan, Task 9) ─────────────────

  // ── Chapter title shown in header ───────────────────────────────────────────

  // ── Contents ▾ dropdown switcher ────────────────────────────────────────────

  it('selecting a chapter from the dropdown navigates to that chapter route', async () => {
    renderWorkspaceRoute('/book/book-1/chapter/c2');

    fireEvent.click(await screen.findByRole('button', { name: 'Chapter menu: Chapter Two' }));
    fireEvent.click(await screen.findByRole('option', { name: /Chapter Three/i }));

    await waitFor(() => {
      expect(screen.getByTestId('pathname')).toHaveTextContent('/book/book-1/chapter/c3');
    });
  });

  it('persists the chosen chapter in localStorage via setLastChapter', async () => {
    renderWorkspaceRoute('/book/book-1/chapter/c2');

    // Wait for chapter data to load and effect to run
    await screen.findByRole('button', { name: 'Chapter menu: Chapter Two' });

    expect(localStorage.getItem('studio.book.book-1.lastChapter')).toBe('c2');
  });

  // ── Prev / Next navigation ──────────────────────────────────────────────────
  // Previous and next live in the chapter menu, opened from the title (M3).
  async function openChapterMenu(title: string) {
    fireEvent.click(await screen.findByRole('button', { name: `Chapter menu: ${title}` }));
    return screen.findByRole('dialog', { name: 'Chapter menu' });
  }

  it('Previous chapter button is disabled for the first chapter', async () => {
    renderWorkspaceRoute('/book/book-1/chapter/c1');
    await openChapterMenu('Chapter One');

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Previous chapter' })).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: 'Previous chapter' })).toBeDisabled();
  });

  it('Next chapter button is disabled for the last chapter', async () => {
    renderWorkspaceRoute('/book/book-1/chapter/c3');
    await openChapterMenu('Chapter Three');

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Next chapter' })).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: 'Next chapter' })).toBeDisabled();
  });

  it('clicking Next navigates to the next chapter route', async () => {
    renderWorkspaceRoute('/book/book-1/chapter/c1');
    await openChapterMenu('Chapter One');

    // The Next/Previous buttons render immediately (before chapters have
    // loaded from the mocked async fetchChapters), disabled until the
    // adjacent-chapter id is known. Waiting only for presence races the
    // fetch: clicking a still-disabled button is a silent no-op, and
    // jsdom does not dispatch click on disabled controls. Wait for the
    // settled (enabled) state instead of a longer timeout (R4).
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Next chapter: Chapter Two' })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Next chapter: Chapter Two' }));

    await waitFor(() => {
      expect(screen.getByTestId('pathname')).toHaveTextContent('/book/book-1/chapter/c2');
    });
  });

  it('clicking Previous navigates to the previous chapter route', async () => {
    renderWorkspaceRoute('/book/book-1/chapter/c3');
    await openChapterMenu('Chapter Three');

    // See "clicking Next navigates..." above: wait for enabled, not just present.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Previous chapter: Chapter Two' })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Previous chapter: Chapter Two' }));

    await waitFor(() => {
      expect(screen.getByTestId('pathname')).toHaveTextContent('/book/book-1/chapter/c2');
    });
  });

  // ── Mode memory ─────────────────────────────────────────────────────────────

  it('opens a chapter in Write when it has no remembered mode', async () => {
    renderWorkspaceRoute('/book/book-1/chapter/c1');
    const switcher = await screen.findByTestId('mode-switch');
    expect(within(switcher).getByRole('tab', { name: 'Write' })).toHaveAttribute('aria-selected', 'true');
  });

  it('reopens each chapter on the mode it was last on', async () => {
    localStorage.setItem('studio.chapter.c2.lastTab', 'booth');
    renderWorkspaceRoute('/book/book-1/chapter/c2');
    const switcher = await screen.findByTestId('mode-switch');
    expect(within(switcher).getByRole('tab', { name: 'Listen' })).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(within(switcher).getByRole('tab', { name: 'Write' }));
    expect(localStorage.getItem('studio.chapter.c2.lastTab')).toBe('write');
    expect(localStorage.getItem('studio.chapter.c1.lastTab')).toBeNull();
  });

  it('opens in Write when the remembered mode is not a known mode', async () => {
    localStorage.setItem('studio.chapter.c1.lastTab', 'retired-mode');
    renderWorkspaceRoute('/book/book-1/chapter/c1');
    const switcher = await screen.findByTestId('mode-switch');
    expect(within(switcher).getByRole('tab', { name: 'Write' })).toHaveAttribute('aria-selected', 'true');
  });

  // ── Lexicon (overflow menu → inspector) ────────────────────────────────────

  async function toggleLexiconFromMenu() {
    fireEvent.click(await screen.findByRole('button', { name: 'More' }));
    fireEvent.click(await within(await screen.findByRole('menu', { name: 'More' })).findByRole('menuitemcheckbox', { name: 'Pronunciation' }));
  }

  it('choosing Pronunciation from the More menu opens the panel in the inspector', async () => {
    renderWorkspaceRoute('/book/book-1/chapter/c1');
    await toggleLexiconFromMenu();
    const panel = await screen.findByTestId('lexicon-panel-stub');
    expect(screen.getByTestId('inspector')).toContainElement(panel);
  });

  it('clicking the panel close button hides the panel', async () => {
    renderWorkspaceRoute('/book/book-1/chapter/c1');
    await toggleLexiconFromMenu();
    expect(await screen.findByTestId('lexicon-panel-stub')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Close Pronunciation panel/i }));

    expect(screen.queryByTestId('lexicon-panel-stub')).not.toBeInTheDocument();
  });

  it('choosing Pronunciation again closes the panel', async () => {
    renderWorkspaceRoute('/book/book-1/chapter/c1');
    await toggleLexiconFromMenu();
    expect(await screen.findByTestId('lexicon-panel-stub')).toBeInTheDocument();

    await toggleLexiconFromMenu();
    expect(screen.queryByTestId('lexicon-panel-stub')).not.toBeInTheDocument();
  });

  it('LexiconPanel receives the current bookId as projectId', async () => {
    renderWorkspaceRoute('/book/book-1/chapter/c1');
    await toggleLexiconFromMenu();

    expect(await screen.findByTestId('lexicon-panel-stub')).toHaveAttribute('data-project-id', 'book-1');
  });

  it('shows no read-along panel above the text', async () => {
    renderWorkspaceRoute('/book/book-1/chapter/c1');
    await screen.findByTestId('workspace-toolbar');
    expect(screen.queryByRole('region', { name: 'Read along' })).not.toBeInTheDocument();
  });
});
