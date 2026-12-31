import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { WriteTool } from '@/pages/ChapterEditor/components/DirectorsConsole/WriteTool';
import { api } from '@/api';
import { getSnapshot, notifyError, reportTime, resetPlayerBusForTests } from '@/store/playerBus';
import { emitToast } from '@/utils/toast';
import type { Chapter, ScriptSpan } from '@/types';

// Boundaries only: the network, the book context, the toast and the dirty guard.
vi.mock('@/api', () => ({
  api: {
    fetchChapter: vi.fn(),
    updateChapter: vi.fn(),
    previewSourceTextResync: vi.fn(),
    fetchScriptView: vi.fn(),
    generateSegments: vi.fn(),
    addProcessingQueue: vi.fn(),
  },
}));
vi.mock('@/utils/toast', () => ({ emitToast: vi.fn(), dismissToastByKey: vi.fn(), TOAST_UNDO_MS: 10000 }));
vi.mock('@/pages/ChapterEditor/components/DirectorsConsole/DirtyGuardContext', () => ({
  useDirtyGuard: () => ({ setDirty: vi.fn() }),
}));
let mockChapter: Chapter;
vi.mock('@/pages/Book/BookDataContext', () => ({
  useBookDataContext: () => ({ bookId: 'b1', chapters: [mockChapter], jobs: {}, reload: vi.fn() }),
}));

const rendered = {
  id: 'c1', project_id: 'b1', title: 'One', text_content: 'First paragraph.\nSecond paragraph.', text_revision: 'r1',
  audio_status: 'done', has_wav: true, char_count: 34, total_segments_count: 2, done_segments_count: 2,
} as Chapter;

function span(id: string, text: string, file: string | null): ScriptSpan {
  return {
    id, order_index: 0, text, sanitized_text: text, character_id: null, speaker_profile_name: null,
    status: file ? 'rendered' : 'draft', audio_file_path: file, audio_generated_at: 1, char_count: text.length, sanitized_char_count: text.length,
  };
}

const preview = (lost: number) => ({
  total_segments_before: 2, total_segments_after: 2, preserved_assignments_count: 0,
  lost_assignments_count: lost, affected_character_names: [], is_destructive: lost > 0,
});

async function renderWrite() {
  const Body = WriteTool.component;
  render(
    <MemoryRouter initialEntries={['/book/b1/chapter/c1']}>
      <Routes><Route path="/book/:bookId/chapter/:chapterId" element={<Body />} /></Routes>
    </MemoryRouter>,
  );
  const box = await screen.findByRole('textbox', { name: 'Chapter manuscript text' });
  await waitFor(() => expect(box).not.toBeDisabled());
  return box as HTMLTextAreaElement;
}

function placeCaret(box: HTMLTextAreaElement, position: number) {
  box.focus();
  box.setSelectionRange(position, position);
  fireEvent.keyUp(box);
}

describe('Write', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    resetPlayerBusForTests();
    mockChapter = rendered;
    vi.mocked(api.fetchChapter).mockImplementation(async () => mockChapter);
    vi.mocked(api.updateChapter).mockImplementation(async (_id, data) => ({ status: 'ok', chapter: { ...mockChapter, text_content: data.text_content, text_revision: 'r2' } }));
    vi.mocked(api.previewSourceTextResync).mockResolvedValue(preview(0));
    vi.mocked(api.fetchScriptView).mockResolvedValue({
      chapter_id: 'c1', base_revision_id: null, paragraphs: [], render_batches: [], audio_groups: [],
      spans: [span('s1', 'First paragraph.\n', 's1.wav'), span('s2', 'Second paragraph.', 's2.wav')],
    });
  });

  it('puts the cursor in the text of a new blank chapter', async () => {
    mockChapter = { ...rendered, text_content: '', char_count: 0, audio_status: 'unprocessed', has_wav: false, total_segments_count: 0, done_segments_count: 0 };
    const box = await renderWrite();
    await waitFor(() => expect(box).toHaveFocus());
  });

  it('plays the paragraph holding the caret without saving or rendering unchanged text', async () => {
    const box = await renderWrite();
    placeCaret(box, box.value.length);
    fireEvent.click(await screen.findByRole('button', { name: 'Play paragraph 2' }));

    await waitFor(() => expect(getSnapshot().audioUrl).toContain('filename=s2.wav'));
    expect(api.updateChapter).not.toHaveBeenCalled();
    expect(api.generateSegments).not.toHaveBeenCalled();

    placeCaret(box, 0);
    expect(await screen.findByRole('button', { name: 'Play paragraph 1' })).toBeInTheDocument();
  });

  it('says why a paragraph did not play in the header, clear of the text', async () => {
    const fetchSpy = vi.spyOn(window, 'fetch').mockResolvedValue(new Response(null, { status: 206 }));
    const box = await renderWrite();
    placeCaret(box, box.value.length);
    fireEvent.click(await screen.findByRole('button', { name: 'Play paragraph 2' }));
    await waitFor(() => expect(getSnapshot().playing).toBe(true));
    await act(async () => notifyError());

    const message = await screen.findByText(/Couldn't play this line/);
    expect(message.closest('.chapter-text-panel__header')).not.toBeNull();
    expect(message.closest('.chapter-text-panel__editor')).toBeNull();
    fetchSpy.mockRestore();
  });

  it('saves changed text without a preview when no voice would be lost, on Option+Space', async () => {
    const box = await renderWrite();
    fireEvent.change(box, { target: { value: 'First paragraph.\nSecond paragraph. More.' } });
    placeCaret(box, box.value.length);
    expect(fireEvent.keyDown(box, { key: '\u00a0', code: 'Space', altKey: true })).toBe(false);

    await waitFor(() => expect(api.updateChapter).toHaveBeenCalledWith('c1', { text_content: 'First paragraph.\nSecond paragraph. More.', base_revision: 'r1' }));
    await waitFor(() => expect(getSnapshot().audioUrl).toContain('filename=s2.wav'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.addProcessingQueue).not.toHaveBeenCalled();
  });

  it('shows the preview first when voices would be lost, and saves only once confirmed', async () => {
    vi.mocked(api.previewSourceTextResync).mockResolvedValue(preview(1));
    const box = await renderWrite();
    fireEvent.change(box, { target: { value: 'Changed.\nSecond paragraph.' } });
    placeCaret(box, box.value.length);
    fireEvent.click(await screen.findByRole('button', { name: 'Play paragraph 2' }));

    const confirm = await screen.findByRole('button', { name: 'Commit and Play' });
    expect(api.updateChapter).not.toHaveBeenCalled();
    fireEvent.click(confirm);

    await waitFor(() => expect(getSnapshot().audioUrl).toContain('filename=s2.wav'));
    expect(api.updateChapter).toHaveBeenCalledTimes(1);
    expect(api.addProcessingQueue).not.toHaveBeenCalled();
  });

  it('ignores a held Option+Space', async () => {
    const box = await renderWrite();
    placeCaret(box, box.value.length);
    fireEvent.keyDown(box, { code: 'Space', altKey: true });
    await waitFor(() => expect(getSnapshot().playing).toBe(true));

    expect(fireEvent.keyDown(box, { code: 'Space', altKey: true, repeat: true })).toBe(false);
    expect(getSnapshot().playing).toBe(true);
  });

  it('keeps the draft and plays nothing when the save is refused as a conflict', async () => {
    vi.mocked(api.updateChapter).mockRejectedValue(Object.assign(new Error('conflict'), { status: 409 }));
    const box = await renderWrite();
    fireEvent.change(box, { target: { value: 'My edit.\nSecond paragraph.' } });
    placeCaret(box, box.value.length);
    fireEvent.click(await screen.findByRole('button', { name: 'Play paragraph 2' }));

    await waitFor(() => expect(emitToast).toHaveBeenCalledWith('This chapter changed somewhere else', expect.anything(), expect.anything()));
    expect(box).toHaveValue('My edit.\nSecond paragraph.');
    expect(getSnapshot().audioUrl).toBeNull();
    expect(api.generateSegments).not.toHaveBeenCalled();
  });

  it('names every paragraph a stored line holds', async () => {
    mockChapter = { ...rendered, text_content: 'One.\nTwo.\nThree.\nFour.' };
    vi.mocked(api.fetchScriptView).mockResolvedValue({
      chapter_id: 'c1', base_revision_id: null, paragraphs: [], render_batches: [], audio_groups: [],
      spans: [span('s1', 'One.\nTwo.\nThree.\nFour.', 's1.wav')],
    });
    const box = await renderWrite();
    placeCaret(box, box.value.indexOf('Three'));

    const button = await screen.findByRole('button', { name: 'Play paragraphs 1 to 4' });
    expect(button).toHaveAttribute('title', 'Play paragraphs 1 to 4');
  });

  it('plays a whole paragraph whose batch neighbour has no audio', async () => {
    const batch = {
      id: 'batch_1', span_ids: ['s1', 's2'], segment_ids: ['s1', 's2'], status: 'draft' as const,
      audio_file_path: 's1.wav', asset_url: null, order_index: 0, estimated_work_weight: 34,
    };
    vi.mocked(api.fetchScriptView).mockResolvedValue({
      chapter_id: 'c1', base_revision_id: null, paragraphs: [], render_batches: [batch], audio_groups: [batch],
      spans: [span('s1', 'First paragraph.\n', 's1.wav'), span('s2', 'Second paragraph.', null)],
    });
    const box = await renderWrite();
    placeCaret(box, 0);
    fireEvent.click(await screen.findByRole('button', { name: 'Play paragraph 1' }));

    await waitFor(() => expect(getSnapshot().audioUrl).toContain('filename=s1.wav'));
    reportTime(0, 10);
    reportTime(9.5, 10);
    expect(getSnapshot().playing).toBe(true);
  });
});
