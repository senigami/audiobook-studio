/** Words typed in Write that Studio has not confirmed: leaving, closing and coming back. */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { useChapterText } from '@/pages/Book/lib/useChapterText';
import { abandonUnsent } from '@/pages/Book/lib/unsentText';
import { APP_TOAST_EVENT } from '@/utils/toast';
import type { Chapter } from '@/types';

vi.mock('@/api', () => ({ api: { fetchChapter: vi.fn(), updateChapter: vi.fn(), fetchSegments: vi.fn().mockResolvedValue([]) } }));

const ID = 'ch-1';
const KEY = `studio-unsent-text:${ID}`;
const OFFER_KEY = `studio-unsent-offer:${ID}`;

/** A server that checks revisions, as the real one does. */
function fakeStudio(over: Partial<Chapter> = {}) {
  const state = { text: 'Saved text', revision: 0, down: false };
  const chapter = () => ({ id: ID, project_id: 'b', title: 'The Gate', audio_status: 'unprocessed', char_count: 10, total_segments_count: 0, ...over, text_content: state.text, text_revision: `rev-${state.revision}` }) as Chapter;
  const answer = () => { if (state.down) throw new TypeError('Failed to fetch'); };
  vi.mocked(api.fetchChapter).mockImplementation(async () => { answer(); return chapter(); });
  vi.mocked(api.updateChapter).mockImplementation(async (_id, body) => {
    answer();
    const save = body as { text_content: string; base_revision: string };
    if (save.base_revision !== `rev-${state.revision}`) throw Object.assign(new Error('changed'), { status: 409 });
    state.text = save.text_content;
    state.revision += 1;
    return { status: 'ok', chapter: chapter(), lost_assignments_count: 0 };
  });
  return { state, chapter };
}

const toasts: { message: string; action?: { label: string; onClick: () => void } }[] = [];
const listen = (event: Event) => { toasts.push((event as CustomEvent).detail); };
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const asksOnClose = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
const open = async (studio: ReturnType<typeof fakeStudio>) => {
  const view = renderHook(() => useChapterText(studio.chapter()));
  await pass(0);
  return view;
};

describe('words Studio has not confirmed', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    toasts.length = 0;
    window.localStorage.clear();
    window.addEventListener(APP_TOAST_EVENT, listen);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    window.removeEventListener(APP_TOAST_EVENT, listen);
    vi.useRealTimers();
  });

  it('sends them once Studio is back, after the chapter was left', async () => {
    const studio = fakeStudio();
    const view = await open(studio);
    act(() => view.result.current.setText('New words'));
    studio.state.down = true;
    view.unmount();
    await pass(5000);
    expect(toasts.map((toast) => toast.message)).toEqual(['Your last edits to The Gate are waiting for Studio.']);
    expect(asksOnClose()).toBe(true);
    studio.state.down = false;
    await pass(2000);
    expect(studio.state.text).toBe('New words');
    expect(toasts.at(-1)?.message).toBe('Saved your last edits to The Gate.');
    expect(asksOnClose()).toBe(false);
    expect(window.localStorage).toHaveLength(0);
  });

  it('shows and saves them when the chapter opens again before they were sent', async () => {
    const studio = fakeStudio();
    const view = await open(studio);
    act(() => view.result.current.setText('New words'));
    studio.state.down = true;
    view.unmount();
    await pass(0);
    const back = await open(studio);
    await pass(100);
    studio.state.down = false;
    await pass(2000);
    expect(back.result.current.text).toBe('New words');
    await pass(1500);
    expect(studio.state).toMatchObject({ text: 'New words', revision: 1 });
  });

  it('keeps an edit of a rendered chapter that is left with Back, and saves nothing by itself', async () => {
    const studio = fakeStudio({ audio_status: 'done', has_wav: true });
    const view = await open(studio);
    expect(asksOnClose()).toBe(false);
    act(() => view.result.current.setText('New words'));
    expect(asksOnClose()).toBe(true);
    view.unmount();
    expect(toasts.at(-1)?.message).toBe('Your unsaved words in The Gate are kept for when you come back.');
    const back = await open(studio);
    await pass(5000);
    expect(back.result.current.text).toBe('New words');
    expect(studio.state.text).toBe('Saved text');
    act(() => toasts.at(-1)?.action?.onClick());
    expect(back.result.current.text).toBe('Saved text');
    back.unmount();
    expect(window.localStorage).toHaveLength(0);
  });

  it('keeps nothing when the person chose to lose the edit', async () => {
    const studio = fakeStudio({ audio_status: 'done', has_wav: true });
    const view = await open(studio);
    act(() => view.result.current.setText('New words'));
    abandonUnsent(ID);
    view.unmount();
    const back = await open(studio);
    expect(back.result.current.text).toBe('Saved text');
    expect(toasts).toEqual([]);
  });

  it('keeps words typed while a save is on its way when the tab closes, and shows them over that save', async () => {
    const studio = fakeStudio();
    const view = await open(studio);
    // Both answers are lost with the page; only the first save lands.
    vi.mocked(api.updateChapter).mockImplementation(() => new Promise(() => {}));
    act(() => view.result.current.setText('New'));
    await pass(1500);
    act(() => view.result.current.setText('New words'));
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    const stored = window.localStorage.getItem(KEY)!;
    view.unmount();
    window.localStorage.setItem(KEY, stored);
    const after = fakeStudio();
    Object.assign(after.state, { text: 'New', revision: 1 });
    const back = await open(after);
    expect(back.result.current.text).toBe('New words');
    await pass(1500);
    expect(after.state.text).toBe('New words');
  });

  it('offers them, and replaces nothing, when the chapter changed meanwhile', async () => {
    const studio = fakeStudio();
    window.localStorage.setItem(KEY, JSON.stringify({ text: 'New words', base: 'rev-0', sent: [] }));
    Object.assign(studio.state, { text: 'Changed elsewhere', revision: 4 });
    const view = await open(studio);
    await pass(5000);
    expect(view.result.current.text).toBe('Changed elsewhere');
    expect(api.updateChapter).not.toHaveBeenCalled();
    expect(toasts.at(-1)).toMatchObject({ message: 'You have unsaved words from an earlier visit.', action: { label: 'Bring them back' } });
    act(() => toasts.at(-1)?.action?.onClick());
    expect(view.result.current.text).toBe('New words');
  });

  it('keeps newer words when an older save lands after leaving and theirs then fails', async () => {
    const studio = fakeStudio();
    const view = await open(studio);
    let land = () => {};
    vi.mocked(api.updateChapter).mockImplementationOnce(() => new Promise((resolve) => {
      land = () => {
        Object.assign(studio.state, { text: 'New', revision: 1, down: true });
        resolve({ status: 'ok', chapter: studio.chapter(), lost_assignments_count: 0 });
      };
    }));
    act(() => view.result.current.setText('New'));
    await pass(1500);
    act(() => view.result.current.setText('New words'));
    view.unmount();
    land();
    await pass(1000);
    expect(JSON.parse(window.localStorage.getItem(KEY)!).text).toBe('New words');
  });

  it('keeps an offer nobody answered when other text is saved', async () => {
    const studio = fakeStudio();
    window.localStorage.setItem(KEY, JSON.stringify({ text: 'New words', base: 'rev-0', sent: [] }));
    Object.assign(studio.state, { text: 'Changed elsewhere', revision: 4 });
    const view = await open(studio);
    act(() => view.result.current.setText('Changed elsewhere!'));
    await pass(1500);
    expect(studio.state.text).toBe('Changed elsewhere!');
    expect(JSON.parse(window.localStorage.getItem(OFFER_KEY)!).text).toBe('New words');
  });

  it('keeps an offer nobody answered when other words are typed and the chapter is left before they save', async () => {
    const studio = fakeStudio();
    window.localStorage.setItem(KEY, JSON.stringify({ text: 'New words', base: 'rev-0', sent: [] }));
    Object.assign(studio.state, { text: 'Changed elsewhere', revision: 4 });
    const view = await open(studio);
    act(() => view.result.current.setText('Something else'));
    view.unmount();
    await pass(1000);
    expect(studio.state.text).toBe('Something else');
    toasts.length = 0;
    const back = await open(studio);
    expect(toasts.at(-1)).toMatchObject({ action: { label: 'Bring them back' } });
    act(() => toasts.at(-1)?.action?.onClick());
    expect(back.result.current.text).toBe('New words');
  });

  it('never puts a passed-over offer in the box by itself, even when the old text is back', async () => {
    const studio = fakeStudio();
    window.localStorage.setItem(KEY, JSON.stringify({ text: 'New words', base: 'rev-0', sent: [] }));
    Object.assign(studio.state, { text: 'Changed elsewhere', revision: 4 });
    (await open(studio)).unmount();
    Object.assign(studio.state, { text: 'Saved text', revision: 0 });
    const view = await open(studio);
    expect(view.result.current.text).toBe('Saved text');
    expect(toasts.at(-1)?.message).toBe('You have unsaved words from an earlier visit.');
  });

  it('still saves by itself in a chapter whose only render failed', async () => {
    const studio = fakeStudio({ failed_segments_count: 2, total_segments_count: 2, done_segments_count: 0 });
    const view = await open(studio);
    expect(view.result.current.lifecycle).toBe('Error');
    act(() => view.result.current.setText('New words'));
    await pass(1500);
    expect(studio.state.text).toBe('New words');
  });

  it('lifts Error once a retried line has its audio', async () => {
    const studio = fakeStudio({ failed_segments_count: 1, total_segments_count: 2, done_segments_count: 1 });
    const view = renderHook(({ tick }) => useChapterText(studio.chapter(), undefined, tick), { initialProps: { tick: 0 } });
    await pass(0);
    expect(view.result.current.lifecycle).toBe('Error');
    const fixed = { ...studio.chapter(), failed_segments_count: 0, done_segments_count: 2 };
    vi.mocked(api.fetchChapter).mockResolvedValue(fixed);
    view.rerender({ tick: 1 });
    await pass(0);
    expect(view.result.current.lifecycle).not.toBe('Error');
  });

  it('says nothing when the server already holds them', async () => {
    const studio = fakeStudio();
    window.localStorage.setItem(KEY, JSON.stringify({ text: 'Saved text', base: 'rev-7', sent: [] }));
    await open(studio);
    expect(toasts).toEqual([]);
    expect(window.localStorage).toHaveLength(0);
  });
});
