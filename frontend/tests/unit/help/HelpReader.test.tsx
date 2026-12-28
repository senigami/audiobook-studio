import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recordRecentBook, resetRecentBooksCacheForTests } from '@/app/layout/recentBooks';
import { setLastChapter } from '@/pages/Book/lib/stages';
import { HelpReader } from '@/help/HelpReader';
import { searchTopics } from '@/help/search';
import { HelpPage } from '@/pages/Help/HelpPage';

const Probe = () => <div data-testid="pathname">{useLocation().pathname}</div>;

const app = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Probe />
    <Routes>
      <Route path="/help/*" element={<HelpPage />} />
      <Route path="*" element={null} />
    </Routes>
  </MemoryRouter>,
);

const heading = () => screen.getByRole('heading', { level: 1 });
const field = () => screen.getByRole('combobox', { name: 'Search Help' });

const hrefFor = (page: string) => `/help/${page}`;

describe('HelpReader', () => {
  beforeEach(() => {
    localStorage.clear();
    resetRecentBooksCacheForTests();
  });

  it('shows the first topic of Your book, with its group, summary, scene and page title', () => {
    render(<HelpReader hrefFor={hrefFor} page={null} onOpen={vi.fn()} />);
    expect(heading()).toHaveTextContent('Library');
    const article = screen.getByRole('article');
    expect(within(article).getByText('Your book')).toBeInTheDocument();
    expect(within(article).getByTitle('Add a book and chapters')).toHaveAttribute('src', '/demo/#/scene/add-book?embed=1&theme=light');
    expect(document.title).toBe('Library | Audiobook Studio Help');
    expect(screen.queryByRole('button', { name: 'Open this screen' })).toBeNull();
  });

  it.each(['no/such', 'user-guide', '__proto__', '../user-guide/voice-lab'])('says %s is not a topic and keeps the list working', (page) => {
    const onOpen = vi.fn();
    render(<HelpReader hrefFor={hrefFor} page={page} onOpen={onOpen} />);
    expect(heading()).toHaveTextContent("That topic isn't here");
    fireEvent.click(screen.getByRole('link', { name: 'Voice Lab' }));
    expect(onOpen).toHaveBeenCalledWith('user-guide/voice-lab');
  });

  it('gives every topic link its own address, and leaves a modified click to the browser', () => {
    const onOpen = vi.fn();
    render(<HelpReader hrefFor={hrefFor} page="user-guide/project-library" onOpen={onOpen} />);
    const row = screen.getByRole('link', { name: 'Voice Lab' });
    const inText = within(screen.getByRole('article')).getByRole('link', { name: 'Book Tabs' });
    expect(row).toHaveAttribute('href', '/help/user-guide/voice-lab');
    expect(inText).toHaveAttribute('href', '/help/user-guide/project-workspace');
    for (const link of [row, inText]) {
      // jsdom cannot navigate, so stop the default after the reader has had its say.
      let prevented: boolean | undefined;
      const watch = (event: Event) => { prevented = event.defaultPrevented; event.preventDefault(); };
      window.addEventListener('click', watch, { once: true });
      fireEvent.click(link, { metaKey: true });
      expect(prevented).toBe(false);
    }
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('moves the focus to the new topic when a link in the text opens it', async () => {
    app('/help/user-guide/project-library');
    fireEvent.click(within(screen.getByRole('article')).getByRole('link', { name: 'Book Tabs' }));
    await waitFor(() => expect(heading()).toHaveTextContent('Book Tabs'));
    expect(heading()).toHaveFocus();
  });

  it('opens a topic whose address ends in a slash', () => {
    app('/help/user-guide/voice-lab/');
    expect(heading()).toHaveTextContent('Voice Lab');
  });

  it('says a deeper address is not a topic', () => {
    app('/help/a/b/c');
    expect(heading()).toHaveTextContent("That topic isn't here");
  });

  it('opens the closed group that holds the open topic, and only that one', () => {
    render(<HelpReader hrefFor={hrefFor} page="api/auth" onOpen={vi.fn()} />);
    const group = (name: string) => screen.getByRole('heading', { name, level: 2, hidden: true }).closest('details');
    expect(group('For developers')).toHaveAttribute('open');
    expect(group('Getting started')).not.toHaveAttribute('open');
  });

  it('posts a theme change to the scene without changing its address', async () => {
    render(<HelpReader hrefFor={hrefFor} page="user-guide/voice-lab" onOpen={vi.fn()} />);
    const frame = screen.getByTitle('Make a voice from samples') as HTMLIFrameElement;
    const src = frame.getAttribute('src');
    const post = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {});
    act(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await waitFor(() => expect(post).toHaveBeenCalledWith({ type: 'studio-scene', theme: 'dark' }, window.location.origin));
    expect(frame.getAttribute('src')).toBe(src);
    document.documentElement.removeAttribute('data-theme');
  });

  it('ranks a title match first, and finds a word that is only in the text', () => {
    const found = searchTopics('queue');
    expect(found[0].title.toLowerCase()).toContain('queue');
    const firstOther = found.findIndex(topic => !topic.title.toLowerCase().includes('queue'));
    expect(found.slice(firstOther).every(topic => !topic.title.toLowerCase().includes('queue'))).toBe(true);
    expect(searchTopics('possessed').map(topic => topic.id)).toEqual(['user-guide/troubleshooting']);
    expect(searchTopics('mission control').map(topic => topic.id)).toEqual(['user-guide/processing-queue']);
    expect(searchTopics('   ')).toEqual([]);
  });

  it('searches, moves and opens by keyboard alone, and Escape clears', async () => {
    const onOpen = vi.fn();
    render(<HelpReader hrefFor={hrefFor} page={null} onOpen={onOpen} />);
    fireEvent.change(field(), { target: { value: 'queue' } });
    const options = await screen.findAllByRole('option');
    fireEvent.keyDown(field(), { key: 'ArrowDown' });
    await waitFor(() => expect(options[1]).toHaveAttribute('aria-selected', 'true'));
    fireEvent.keyDown(field(), { key: 'ArrowUp' });
    fireEvent.keyDown(field(), { key: 'ArrowUp' });
    await waitFor(() => expect(options[options.length - 1]).toHaveAttribute('aria-selected', 'true'));
    fireEvent.keyDown(field(), { key: 'ArrowDown' });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(onOpen).toHaveBeenCalledWith(searchTopics('queue')[0].id);
    await waitFor(() => expect(field()).toHaveValue(''));

    fireEvent.change(field(), { target: { value: 'zzzz' } });
    expect(await screen.findByRole('status')).toHaveTextContent('No topics match.');
    fireEvent.keyDown(field(), { key: 'Escape' });
    await waitFor(() => expect(field()).toHaveValue(''));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it.each([
    ['user-guide/project-library', '/library'],
    ['user-guide/voice-lab', '/voices'],
    ['user-guide/characters-tab', '/book/b2/cast'],
    ['user-guide/project-workspace', '/book/b2/book'],
    ['user-guide/chapter-editor', '/book/b2/chapter/c7'],
  ])('"Open this screen" on %s goes to %s', async (page, to) => {
    recordRecentBook({ id: 'b1', title: 'Older', coverUrl: null });
    recordRecentBook({ id: 'b2', title: 'Newest', coverUrl: null });
    setLastChapter('b2', 'c7');
    app(`/help/${page}`);
    fireEvent.click(screen.getByRole('button', { name: 'Open this screen' }));
    await waitFor(() => expect(screen.getByTestId('pathname').textContent).toBe(to));
  });

  it.each([
    ['user-guide/characters-tab', false, '/library'],
    ['user-guide/chapter-editor', false, '/library'],
    ['user-guide/chapter-editor', true, '/book/b1/contents'],
  ])('%s with a recent book: %s goes to %s', async (page, book, to) => {
    if (book) recordRecentBook({ id: 'b1', title: 'Only', coverUrl: null });
    app(`/help/${page}`);
    fireEvent.click(screen.getByRole('button', { name: 'Open this screen' }));
    await waitFor(() => expect(screen.getByTestId('pathname').textContent).toBe(to));
  });

  it('follows a link inside a page', async () => {
    app('/help/user-guide/voice-lab');
    fireEvent.click(within(screen.getByRole('article')).getByRole('link', { name: 'Voice Cloning Quality' }));
    await waitFor(() => expect(screen.getByTestId('pathname').textContent).toBe('/help/engines/voice-quality'));
  });
});
