import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BookToolbar } from '@/app/layout/BookToolbar';
import { summarizeChapterProgress } from '@/app/layout/bookToolbarModel';
import { setBookIdentity } from '@/app/layout/bookIdentityStore';
import type { Chapter, Job } from '@/types';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
}

const chapter = (id: string, audio_status: Chapter['audio_status']): Chapter =>
  ({ id, project_id: 'b1', title: id, audio_status } as Chapter);

function setPhone(matches: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(max-width: 768px)' ? matches : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LocationProbe />
      <BookToolbar />
    </MemoryRouter>,
  );
}

describe('BookToolbar', () => {
  beforeEach(() => {
    setPhone(false);
    act(() => {
      setBookIdentity({
        id: 'b1',
        title: 'The Lantern on Briar Hill',
        author: null,
        series: null,
        coverUrl: null,
        runtimeSeconds: 94,
        predictedSeconds: null,
        chapters: [chapter('c1', 'done'), chapter('c2', 'unprocessed'), chapter('c3', 'unprocessed')],
        jobs: {},
      });
    });
  });

  afterEach(() => {
    act(() => setBookIdentity(null));
    vi.unstubAllGlobals();
  });

  it('shows the title, the render glance and the five stages with the current one selected', () => {
    renderAt('/book/b1/contents');

    expect(screen.getByText('The Lantern on Briar Hill')).toBeTruthy();
    expect(screen.getByText('1 of 3 chapters rendered')).toBeTruthy();
    // No runtime or prediction pills in the toolbar.
    expect(screen.queryByText(/Runtime|Predicted/)).toBeNull();

    const tablist = screen.getByRole('tablist', { name: 'Book stages' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Book', 'Contents', 'Cast', 'Pronunciation', 'Publish']);
    const selected = within(tablist).getByRole('tab', { selected: true });
    expect(selected).toHaveTextContent('Contents');
    // Roving focus: only the selected tab is in the Tab order.
    expect(tabs.filter((tab) => tab.tabIndex === 0)).toEqual([selected]);
    expect(selected).toHaveAttribute('aria-controls', 'book-stage-panel');
  });

  it('switches stage on click and drops a legacy ?chapter= (#583)', async () => {
    renderAt('/book/b1/contents?chapter=c2');

    fireEvent.click(screen.getByRole('tab', { name: 'Cast' }));

    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/book\/b1\/cast$/));
  });

  it('moves between stages with the arrow, Home and End keys', async () => {
    renderAt('/book/b1/contents');

    fireEvent.keyDown(screen.getByRole('tab', { name: 'Contents' }), { key: 'ArrowRight' });
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/book/b1/cast'));
    expect(document.activeElement).toHaveTextContent('Cast');

    fireEvent.keyDown(screen.getByRole('tab', { name: 'Cast' }), { key: 'End' });
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/book/b1/publish'));

    fireEvent.keyDown(screen.getByRole('tab', { name: 'Publish' }), { key: 'ArrowRight' });
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/book/b1/book'));
  });

  it('goes back to the Library from the back button', async () => {
    renderAt('/book/b1/cast');

    fireEvent.click(screen.getByRole('button', { name: 'Back to Library' }));

    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/library'));
  });

  it('holds Backups in the More menu, not in the stages', async () => {
    renderAt('/book/b1/contents');

    expect(screen.queryByRole('tab', { name: 'Backups' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Backups' }));

    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/book/b1/backups'));
  });

  it('selects no stage on Backups but keeps one tab reachable', () => {
    renderAt('/book/b1/backups');

    const tabs = screen.getAllByRole('tab');
    expect(tabs.some((tab) => tab.getAttribute('aria-selected') === 'true')).toBe(false);
    expect(tabs.filter((tab) => tab.tabIndex === 0)).toHaveLength(1);
  });

  it('uses a stage menu instead of the segmented control at phone width', async () => {
    setPhone(true);
    renderAt('/book/b1/contents');

    expect(screen.queryByRole('tablist')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stage: Contents' }));
    const current = await screen.findByRole('menuitemradio', { name: 'Contents' });
    expect(current).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Pronunciation' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/book/b1/pronunciation'));
  });

  it('shows no stage control in the chapter editor, which has its own toolbar', () => {
    renderAt('/book/b1/chapter/c1');

    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back to Library' })).toBeNull();
    expect(screen.getByText('The Lantern on Briar Hill')).toBeTruthy();
  });

  it('does not show another book\'s title while the new one loads', () => {
    renderAt('/book/other/contents');

    expect(screen.queryByText('The Lantern on Briar Hill')).toBeNull();
  });
});

describe('summarizeChapterProgress', () => {
  it('counts rendered chapters and started renders, not waiting ones', () => {
    const chapters = [chapter('c1', 'done'), chapter('c2', 'unprocessed'), chapter('c3', 'unprocessed')];
    const jobs = {
      j1: { id: 'j1', project_id: 'b1', chapter_id: 'c2', status: 'running' },
      j2: { id: 'j2', project_id: 'b1', chapter_id: 'c3', status: 'queued' },
    } as unknown as Record<string, Job>;

    expect(summarizeChapterProgress(chapters, jobs)).toBe('1 of 3 chapters rendered, 1 rendering');
    expect(summarizeChapterProgress([chapter('c1', 'unprocessed')], {})).toBe('0 of 1 chapter rendered');
    expect(summarizeChapterProgress([], {})).toBe('No chapters yet');
    expect(summarizeChapterProgress(undefined, {})).toBeNull();
  });
});
