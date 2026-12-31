import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { BookLayout } from '@/pages/Book/BookLayout';

vi.mock('@/api', () => ({ api: {
  fetchScriptView: vi.fn(() => Promise.resolve({ spans: [] })),
  fetchProject: vi.fn(), fetchChapters: vi.fn(), fetchCharacters: vi.fn(),
  fetchProjectAudiobooks: vi.fn(), fetchProjectBackups: vi.fn(), updateChapter: vi.fn(),
} }));
vi.mock('@/pages/ChapterEditor/components/DirectorsConsole/CastTool', () => ({ CastTool: {
  id: 'cast', label: 'Cast', icon: () => null, component: () => <div>Cast</div>, shortcut: 'V',
} }));
vi.mock('@/pages/Book/components/LexiconPanel', () => ({ LexiconPanel: () => null }));

const chapter = {
  id: 'c1', project_id: 'b1', title: 'Old title', text_content: '', speaker_profile_name: null,
  sort_order: 0, audio_status: 'unprocessed', audio_file_path: null, char_count: 0, word_count: 0,
  total_segments_count: 0, done_segments_count: 0,
};

describe('chapter rename through the workspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Chapters open in Write by default; this test only needs the shell, so open on Cast.
    localStorage.setItem('studio.chapter.c1.lastTab', 'cast');
    vi.mocked(api.fetchProject).mockResolvedValue({ id: 'b1', name: 'Book', author: null, series: null, speaker_profile_name: null } as never);
    vi.mocked(api.fetchChapters).mockResolvedValue([chapter] as never);
    vi.mocked(api.fetchCharacters).mockResolvedValue([]);
    vi.mocked(api.fetchProjectAudiobooks).mockResolvedValue([]);
    vi.mocked(api.fetchProjectBackups).mockResolvedValue([]);
    vi.mocked(api.updateChapter).mockImplementation(async (_id, data) => {
      vi.mocked(api.fetchChapters).mockResolvedValue([{ ...chapter, title: data.title! }] as never);
      return { status: 'ok', chapter: { ...chapter, title: data.title! }, lost_assignments_count: 0 } as never;
    });
  });

  it('saves through the chapter API and refreshes the title in place', async () => {
    render(<MemoryRouter initialEntries={['/book/b1/chapter/c1']}><Routes>
      <Route path="/book/:bookId/chapter/:chapterId" element={<BookLayout />} />
    </Routes></MemoryRouter>);
    await screen.findByText('Old title');
    // Rename lives in the chapter menu that opens from the title (M3).
    fireEvent.click(screen.getByRole('button', { name: 'Chapter menu: Old title' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Rename chapter' }));
    const input = await screen.findByRole('textbox', { name: 'Chapter title' });
    fireEvent.change(input, { target: { value: 'New title' } });
    fireEvent.submit(input.closest('form')!);
    await waitFor(() => expect(api.updateChapter).toHaveBeenCalledWith('c1', { title: 'New title' }));
    expect(await screen.findByText('New title')).toBeInTheDocument();
  });
});
