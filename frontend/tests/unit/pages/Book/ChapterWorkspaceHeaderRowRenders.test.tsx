/**
 * #470: an arrow-key step in the chapter menu must re-render only the rows whose
 * focus changed. Re-rendering every row (and its StatusOrb) on every key press made
 * a 120-chapter traversal cost close to a second of CPU, enough to time out under
 * the pre-push hook's full frontend run.
 *
 * StatusOrb is wrapped (the real component still renders) only to count how many
 * rows React rendered; it is a child boundary, not the unit under test.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Chapter } from '@/types';

const orbRenders = vi.hoisted(() => ({ count: 0 }));

vi.mock('@/components/ui/StatusOrb', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui/StatusOrb')>();
  const CountingStatusOrb: typeof actual.StatusOrb = (props) => {
    orbRenders.count += 1;
    return actual.StatusOrb(props);
  };
  return { ...actual, StatusOrb: CountingStatusOrb };
});

import { ChapterWorkspaceHeader } from '@/pages/Book/components/ChapterWorkspaceHeader';
import { _resetCache } from '@/store/bookmarks';

function makeChapters(count: number): Chapter[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `ch-${idx}`,
    project_id: 'book-1',
    title: `Chapter ${idx + 1}`,
    text_content: '',
    speaker_profile_name: null,
    sort_order: idx,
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
  }) as unknown as Chapter);
}

beforeEach(() => {
  localStorage.clear();
  _resetCache();
  orbRenders.count = 0;
});

describe('Chapter menu row renders', () => {
  it('an arrow-key step re-renders only the two rows whose focus changed', async () => {
    const chapters = makeChapters(40);
    render(
      <MemoryRouter>
        <ChapterWorkspaceHeader bookId="book-1" chapters={chapters} activeChapterId="ch-0" />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /^Chapter menu/ }));
    const listbox = await screen.findByRole('listbox', { name: 'Switch chapter' });
    const first = within(listbox).getByRole('option', { name: /Chapter 1$/ });
    const second = within(listbox).getByRole('option', { name: /Chapter 2$/ });
    await waitFor(() => expect(document.activeElement).toBe(first));

    orbRenders.count = 0;
    fireEvent.keyDown(listbox, { key: 'ArrowDown' });
    await waitFor(() => expect(document.activeElement).toBe(second));
    // The row losing focus and the row gaining it; never the other 38.
    expect(orbRenders.count).toBe(2);
  });
});
