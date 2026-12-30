import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { WriteTool } from '@/pages/ChapterEditor/components/DirectorsConsole/WriteTool';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ContentsStage } from '@/pages/Book/stages/ContentsStage';
import { dropDraft, heldDraft, holdDraft } from '@/pages/Book/lib/newChapterDraft';

const handleCreateChapter = vi.fn();
vi.mock('@/api', () => ({ api: { fetchChapter: vi.fn(() => new Promise(() => {})), fetchScriptView: vi.fn(() => new Promise(() => {})) } }));
vi.mock('@/pages/Book/BookDataContext', () => ({
  useBookDataContext: () => ({
    actions: { handleCreateChapter, submitting: false }, chapters: [], jobs: {},
    projectVoiceStatus: { enabled: true }, speakerProfiles: [], speakers: [], engines: [], hiddenChapterIds: new Set(),
  }),
}));

async function startBlank() {
  render(<MemoryRouter><ContentsStage /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: '+ New chapter' }));
  const title = await screen.findByLabelText(/title/i);
  fireEvent.change(title, { target: { value: 'Night' } });
  fireEvent.submit(title.closest('form')!);
  return await screen.findByLabelText('Chapter manuscript text');
}

describe('a new blank chapter while the server is slow', () => {
  beforeEach(() => { handleCreateChapter.mockReset(); dropDraft('new-id'); });

  it('takes typing before the chapter exists and hands it to the new chapter', async () => {
    let answer: () => void = () => {};
    handleCreateChapter.mockImplementation((_t, _x, _f, _o, onCreated) => new Promise((resolve) => {
      answer = () => { onCreated({ id: 'new-id' }); resolve(true); };
    }));
    const box = await startBlank();
    expect(box).toHaveFocus();
    fireEvent.change(box, { target: { value: 'The night train' } });
    await act(async () => answer());
    expect(heldDraft('new-id')).toBe('The night train');
  });

  it('keeps the text and says so when adding fails', async () => {
    let answer: () => void = () => {};
    handleCreateChapter.mockReturnValue(new Promise((resolve) => { answer = () => resolve(false); }));
    const box = await startBlank();
    fireEvent.change(box, { target: { value: 'Kept words' } });
    await act(async () => answer());
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't add the chapter");
    expect(box).toHaveValue('Kept words');
  });
});

describe('Write on a chapter the list does not have yet', () => {
  it('shows the text box with what was already typed', async () => {
    holdDraft('new-id', 'The night');
    render(
      <MemoryRouter initialEntries={['/book/b/chapter/new-id']}>
        <Routes><Route path="/book/:bookId/chapter/:chapterId" element={<WriteTool.component />} /></Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByLabelText('Chapter manuscript text')).toHaveValue('The night');
  });
});
