import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { BookIndexRedirect, BookLayout } from '@/pages/Book';
import { getRecentBooks, resetRecentBooksCacheForTests } from '@/app/layout/recentBooks';

vi.mock('@/api', () => ({
  api: {
    fetchScriptView: vi.fn(() => Promise.resolve({ spans: [] })),
    fetchProject: vi.fn(),
    fetchChapters: vi.fn(),
    fetchCharacters: vi.fn(),
    fetchProjectAudiobooks: vi.fn(),
    fetchProjectBackups: vi.fn(),
    listVoicesWithMetadata: vi.fn(),
    resetChapter: vi.fn(),
    addProcessingQueue: vi.fn(),
  },
}));

// ChapterTextPanel triggers a fetchChapter call on mount; mock it for routing tests.
vi.mock('@/pages/Book/components/ChapterTextPanel', () => ({
  ChapterTextPanel: () => <section aria-label="Chapter preview" />,
}));

// ChapterTable mock ensures we get a stable anchor without framer-motion/reorder deps.
vi.mock('@/pages/Book/components/ChapterTable', () => ({
  ChapterTable: () => <section aria-label="Manuscript chapters" />,
}));

// CastTool's body is a real port of StudioStage.tsx that pulls in the full
// studio data chain (useStudioChapter/useChapterEditor/useRenderGroups) —
// these routing tests only need the Director's Console shell, not Cast's
// internals (covered by CastTool/CastTool.test.tsx), so stub it.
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

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="pathname">{location.pathname}</div>;
}

function SearchProbe() {
  const location = useLocation();
  return <div data-testid="href">{location.pathname + location.search}</div>;
}

function renderBookRoute(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <LocationProbe />
      <Routes>
        <Route path="/book/:bookId" element={<BookIndexRedirect />} />
        <Route path="/book/:bookId/:stage" element={<BookLayout />} />
        <Route path="/book/:bookId/chapter/:chapterId" element={<BookLayout />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('BookLayout', () => {
  const ensureLocalStorage = () => {
    if (typeof localStorage.clear === 'function') return;
    const store = new Map<string, string>();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        clear: () => store.clear(),
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
        key: (index: number) => Array.from(store.keys())[index] ?? null,
        get length() {
          return store.size;
        },
      },
    });
  };

  beforeEach(() => {
    ensureLocalStorage();
    localStorage.clear();
    resetRecentBooksCacheForTests();
    vi.mocked(api.fetchProject).mockResolvedValue({
      id: 'book-1',
      name: 'Book One',
      series: null,
      author: null,
      speaker_profile_name: null,
      cover_image_path: null,
      created_at: 1,
      updated_at: 1,
    });
    vi.mocked(api.fetchChapters).mockResolvedValue([]);
    vi.mocked(api.fetchCharacters).mockResolvedValue([]);
    vi.mocked(api.fetchProjectAudiobooks).mockResolvedValue([]);
    vi.mocked(api.fetchProjectBackups).mockResolvedValue([]);
    vi.mocked(api.listVoicesWithMetadata).mockResolvedValue([]);
  });

  afterEach(() => {
    ensureLocalStorage();
    localStorage.clear();
  });

  it('renders the contents stage as the tab panel, with no in-page tab bar', () => {
    renderBookRoute('/book/book-1/contents');

    // Stages are switched from the window toolbar (BookToolbar), not the page.
    expect(screen.queryByRole('navigation', { name: 'Book tabs' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Backups' })).not.toBeInTheDocument();
    const panel = screen.getByRole('tabpanel', { name: 'Contents' });
    expect(panel).toHaveAttribute('id', 'book-stage-panel');
    expect(screen.getByRole('region', { name: 'Manuscript chapters' })).toBeInTheDocument();
  });

  it('renders Backups (reached from the More menu) as a plain region, not a tab panel', async () => {
    renderBookRoute('/book/book-1/backups');

    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: 'Backups' })).toBeInTheDocument();
  });

  it('redirects the old Lexicon stage to Pronunciation, keeping the query', async () => {
    render(
      <MemoryRouter initialEntries={['/book/book-1/lexicon?chapter=c1']}>
        <SearchProbe />
        <Routes>
          <Route path="/book/:bookId/:stage" element={<BookLayout />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId('href')).toHaveTextContent('/book/book-1/pronunciation?chapter=c1');
    expect(await screen.findByRole('tabpanel', { name: 'Pronunciation' })).toBeInTheDocument();
  });

  it('records the open book in Recent books once it loads', async () => {
    renderBookRoute('/book/book-1/contents');

    await waitFor(() => {
      expect(getRecentBooks()).toEqual([{ id: 'book-1', title: 'Book One', coverUrl: null }]);
    });
  });

  it('gives each book stage exactly one h1 naming the stage', () => {
    renderBookRoute('/book/book-1/contents');

    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent('Contents');
  });

  it('redirects /book/:bookId to book by default', async () => {
    renderBookRoute('/book/book-1');

    // The stage shell renders before the book data resolves, so the region is
    // asserted inside waitFor: asserting it after waiting only on the pathname
    // races the fetch and fails on a slow machine (seen in CI, green locally).
    await waitFor(() => {
      expect(screen.getByTestId('pathname')).toHaveTextContent('/book/book-1/book');
      expect(screen.getByRole('region', { name: 'Book info' })).toBeInTheDocument();
    });
  });

  it('redirects /book/:bookId to the last visited stage when present', async () => {
    localStorage.setItem('studio.book.book-1.lastStage', 'publish');

    renderBookRoute('/book/book-1');

    await waitFor(() => {
      expect(screen.getByTestId('pathname')).toHaveTextContent('/book/book-1/publish');
      expect(screen.getByRole('region', { name: 'Publish' })).toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Book identity' })).toBeInTheDocument();
    });
  });

  it('persists the stage the route shows, so /book/:id returns to it', async () => {
    renderBookRoute('/book/book-1/cast');

    await waitFor(() => {
      expect(localStorage.getItem('studio.book.book-1.lastStage')).toBe('cast');
    });
  });

  it('redirects invalid stages back to the book index redirect', async () => {
    renderBookRoute('/book/book-1/unknown-stage');

    await waitFor(() => {
      expect(screen.getByTestId('pathname')).toHaveTextContent('/book/book-1/book');
    });
  });

  it('hides the tab bar and shows a back-to-contents affordance in the chapter workspace', async () => {
    vi.mocked(api.fetchChapters).mockResolvedValue([
      {
        id: 'c1',
        project_id: 'book-1',
        title: 'Chapter One',
        text_content: '',
        speaker_profile_name: null,
        sort_order: 0,
        audio_status: 'unprocessed',
        audio_file_path: null,
        text_last_modified: null,
        audio_generated_at: null,
        char_count: 50,
        word_count: 10,
        sent_count: 2,
        predicted_audio_length: 5,
        audio_length_seconds: 0,
        total_segments_count: 0,
        done_segments_count: 0,
      } as any,
    ]);

    render(
      <MemoryRouter initialEntries={['/book/book-1/chapter/c1']}>
        <LocationProbe />
        <Routes>
          <Route path="/book/:bookId/:stage" element={<BookLayout />} />
          <Route path="/book/:bookId/chapter/:chapterId" element={<BookLayout />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Back to Contents' })).toBeInTheDocument();
    });

    // Tab bar must not be visible in the workspace
    expect(screen.queryByRole('navigation', { name: 'Book tabs' })).not.toBeInTheDocument();

    // Director's Console renders as the chapter workspace body
    expect(screen.getByTestId('directors-console')).toBeInTheDocument();

    // Clicking back navigates to /contents
    fireEvent.click(screen.getByRole('button', { name: 'Back to Contents' }));
    await waitFor(() => {
      expect(screen.getByTestId('pathname')).toHaveTextContent('/book/book-1/contents');
    });
  });

  // #608: Write has no render of its own, so the host's button must read like
  // Cast's and, on a chapter with its final render, ask before a real rebuild.
  describe('Render chapter in Write mode', () => {
    const renderedChapter = (overrides: Record<string, unknown> = {}) => ({
      id: 'c1', project_id: 'book-1', title: 'Chapter One', text_content: 'Hello.', speaker_profile_name: null,
      sort_order: 0, audio_status: 'done', audio_file_path: 'c1.wav', has_wav: true, text_last_modified: null,
      audio_generated_at: 1, char_count: 6, word_count: 1, sent_count: 1, predicted_audio_length: 1,
      audio_length_seconds: 1, total_segments_count: 1, done_segments_count: 1, ...overrides,
    } as any);

    const renderWorkspace = () => render(
      <MemoryRouter initialEntries={['/book/book-1/chapter/c1']}>
        <Routes>
          <Route path="/book/:bookId/chapter/:chapterId" element={<BookLayout />} />
        </Routes>
      </MemoryRouter>,
    );

    /** The button is disabled until the chapter loads, so wait for it to be clickable. */
    const clickRender = async (name: string) => {
      await waitFor(() => expect(screen.getByRole('button', { name })).toBeEnabled());
      fireEvent.click(screen.getByRole('button', { name }));
    };

    beforeEach(() => {
      vi.mocked(api.resetChapter).mockReset().mockResolvedValue({} as any);
      vi.mocked(api.addProcessingQueue).mockReset().mockResolvedValue({} as any);
    });

    it('reads Re-render chapter on a rendered chapter and rebuilds only after the confirm', async () => {
      vi.mocked(api.fetchChapters).mockResolvedValue([renderedChapter()]);
      renderWorkspace();

      await clickRender('Re-render chapter');
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent('Render this chapter again?');
      expect(api.addProcessingQueue).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: 'Render again' }));
      await waitFor(() => expect(api.addProcessingQueue).toHaveBeenCalledWith('book-1', 'c1', 0, undefined, true));
      // The server resets as part of the request, after its checks pass.
      expect(api.resetChapter).not.toHaveBeenCalled();
    });

    it('closes an open rebuild confirm when the chapter changes, so it never rebuilds the next chapter', async () => {
      vi.mocked(api.fetchChapters).mockResolvedValue([renderedChapter(), renderedChapter({ id: 'c2', title: 'Chapter Two' })]);
      function GoToC2() {
        const navigate = useNavigate();
        return <button type="button" onClick={() => navigate('/book/book-1/chapter/c2')}>Go to c2</button>;
      }
      render(
        <MemoryRouter initialEntries={['/book/book-1/chapter/c1']}>
          <GoToC2 />
          <Routes>
            <Route path="/book/:bookId/chapter/:chapterId" element={<BookLayout />} />
          </Routes>
        </MemoryRouter>,
      );

      await clickRender('Re-render chapter');
      await screen.findByRole('dialog');
      fireEvent.click(screen.getByRole('button', { name: 'Go to c2' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(api.addProcessingQueue).not.toHaveBeenCalled();
    });

    // #619: Write, Revise and Listen share this button, so a chapter over
    // 50,000 characters asks Cast's Large Chapter Warning before it queues.
    it('asks the Large Chapter Warning before queueing a chapter over 50,000 characters', async () => {
      vi.mocked(api.fetchChapters).mockResolvedValue([renderedChapter({
        audio_status: 'unprocessed', audio_file_path: null, has_wav: false, done_segments_count: 0, char_count: 60_000,
      })]);
      renderWorkspace();

      await clickRender('Render chapter');
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent('Large Chapter Warning');
      expect(dialog).toHaveTextContent(`Chapter is long (${(60_000).toLocaleString()} chars). Queue anyway?`);
      expect(api.addProcessingQueue).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: 'Yes, Queue It' }));
      await waitFor(() => expect(api.addProcessingQueue).toHaveBeenCalledWith('book-1', 'c1', 0, undefined, false));
      expect(api.resetChapter).not.toHaveBeenCalled();
    });

    it('cannot be clicked until the chapter has loaded, so it never skips the warning', async () => {
      let loadChapters: (chapters: any[]) => void = () => {};
      vi.mocked(api.fetchChapters).mockReturnValue(new Promise((resolve) => { loadChapters = resolve; }) as any);
      renderWorkspace();

      const button = await screen.findByRole('button', { name: 'Render chapter' });
      expect(button).toBeDisabled();

      loadChapters([renderedChapter({
        audio_status: 'unprocessed', audio_file_path: null, has_wav: false, done_segments_count: 0, char_count: 60_000,
      })]);
      await clickRender('Render chapter');
      expect(await screen.findByRole('dialog')).toHaveTextContent('Large Chapter Warning');
      expect(api.addProcessingQueue).not.toHaveBeenCalled();
    });

    it('queues nothing when the Large Chapter Warning is cancelled', async () => {
      vi.mocked(api.fetchChapters).mockResolvedValue([renderedChapter({
        audio_status: 'unprocessed', audio_file_path: null, has_wav: false, done_segments_count: 0, char_count: 60_000,
      })]);
      renderWorkspace();

      await clickRender('Render chapter');
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent('Large Chapter Warning');
      fireEvent.click(await within(dialog).findByRole('button', { name: 'Cancel' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(api.addProcessingQueue).not.toHaveBeenCalled();
    });

    it('reads Render chapter and queues straight away on a chapter with no audio', async () => {
      vi.mocked(api.fetchChapters).mockResolvedValue([renderedChapter({
        audio_status: 'unprocessed', audio_file_path: null, has_wav: false, done_segments_count: 0,
      })]);
      renderWorkspace();

      await clickRender('Render chapter');
      await waitFor(() => expect(api.addProcessingQueue).toHaveBeenCalledWith('book-1', 'c1', 0, undefined, false));
      expect(api.resetChapter).not.toHaveBeenCalled();
    });
  });

  describe('while the first voice check is running', () => {
    const checking = {
      engine_id: 'alpha', display_name: 'Alpha (Local)', enabled: false, verified: false,
      status: 'unverified', resource: {}, behavior: {},
      first_start: { version: 1, state: 'checking', error: null },
    } as any;
    const failed = { ...checking, first_start: { version: 1, state: 'failed', error: 'x' } };
    const renderAt = (path: string, engines: any[], defaultVoice: string | null = 'Aria') => {
      const layout = (
        <BookLayout
          engines={engines}
          speakerProfiles={[{ name: 'Aria', engine: 'alpha', is_default: true } as any]}
          settings={{ default_speaker_profile: defaultVoice } as any}
        />
      );
      return render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/book/:bookId/:stage" element={layout} />
          <Route path="/book/:bookId/chapter/:chapterId" element={layout} />
        </Routes>
      </MemoryRouter>,
      );
    };

    it('says so on Contents, and in the Queue Remaining tooltip', () => {
      renderAt('/book/book-1/contents', [checking]);
      expect(screen.getByTestId('first-start-note')).toHaveTextContent('Alpha (Local) is getting ready');
      expect(screen.getByRole('button', { name: 'Queue Remaining' })).toHaveAttribute(
        'title', 'Alpha (Local) is getting ready. Voices turn on by themselves.',
      );
    });

    it('says so in the chapter editor when no default voice is set', async () => {
      vi.mocked(api.fetchChapters).mockResolvedValue([{ id: 'c1', project_id: 'book-1', title: 'One' } as any]);
      renderAt('/book/book-1/chapter/c1', [checking], null);

      expect(await screen.findByTestId('first-start-note')).toHaveTextContent('Alpha (Local) is getting ready');
    });

    it.each([
      [checking, 'Alpha (Local) is getting ready', 0],
      [failed, "Alpha (Local) couldn't get ready", 1],
    ])('takes the place of Can\'t render yet in the chapter editor', async (engine, words, links) => {
      vi.mocked(api.fetchChapters).mockResolvedValue([{ id: 'c1', project_id: 'book-1', title: 'One' } as any]);
      renderAt('/book/book-1/chapter/c1', [engine]);

      const note = await screen.findByTestId('first-start-note');
      expect(note).toHaveTextContent(words);
      expect(within(note).queryAllByRole('link', { name: 'Open Engines' })).toHaveLength(links);
      expect(screen.queryByTestId('render-blocked-banner')).toBeNull();
      expect(screen.getByRole('button', { name: 'Render chapter' })).toBeDisabled();
    });
  });
});
