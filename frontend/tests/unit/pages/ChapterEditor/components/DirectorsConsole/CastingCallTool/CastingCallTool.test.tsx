import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { CastingCallTool } from '@/pages/ChapterEditor/components/DirectorsConsole/CastingCallTool';
import { directorsConsoleTools } from '@/pages/ChapterEditor/components/DirectorsConsole/registry';
import { api, type CastingSuggestions } from '@/api';
import type { ScriptViewResponse } from '@/types';

// Boundaries only: the network and the book context.
vi.mock('@/api', () => ({
  api: { fetchCastingSuggestions: vi.fn(), acceptCastingSuggestions: vi.fn(), fetchScriptView: vi.fn() },
}));
const reloadBook = vi.fn().mockResolvedValue(undefined);
const characters = [
  { id: 'c-marcus', name: 'Marcus', color: '#3B82F6' },
  { id: 'c-hale', name: 'Captain Hale', color: '#10B981' },
];
vi.mock('@/pages/Book/BookDataContext', () => ({
  useBookDataContext: () => ({ reload: reloadBook, characters }),
}));

const TEXTS: Record<string, string> = {
  s1: '“Who goes there?” said Marcus.',
  // An emoji ahead of the quotation: offsets count code points.
  s2: '🌧 “Nobody,” Jane replied.',
  s3: '“I heard you,” he said.',
};
const script = {
  chapter_id: 'c1',
  base_revision_id: 'r1',
  spans: Object.entries(TEXTS).map(([id, text]) => ({ id, text, status: 'unprocessed' })),
  paragraphs: [{ id: 'p1', span_ids: ['s1', 's2', 's3'] }],
  render_batches: [],
} as unknown as ScriptViewResponse;

const line = (
  id: string, quote: string, name: string, likely: string[], extra: Partial<CastingSuggestions['lines'][number]> = {},
): CastingSuggestions['lines'][number] => {
  const start = Array.from(TEXTS[id].split(quote)[0]).length;
  return {
    id: `${id}:${start}`, segment_id: id, start_offset: start, end_offset: start + Array.from(quote).length, quote, name,
    basis: 'text', needs_review: false, pronoun: '',
    likely: likely.map((speaker) => ({ name: speaker, character_id: speaker === 'Marcus' ? 'c-marcus' : null })),
    ...extra,
  };
};

const FOUND: CastingSuggestions = {
  version: 2,
  characters: [
    { name: 'Marcus', character_id: 'c-marcus', line_count: 2, unsure_count: 1 },
    { name: 'Jane', character_id: null, line_count: 1, unsure_count: 0 },
  ],
  lines: [
    line('s1', '“Who goes there?”', 'Marcus', ['Marcus', 'Jane']),
    line('s2', '“Nobody,”', 'Jane', ['Jane', 'Marcus']),
    line('s3', '“I heard you,”', 'Marcus', ['Marcus', 'Jane'], { basis: 'pronoun', needs_review: true, pronoun: 'he' }),
  ],
};
const [WHO, NOBODY, HEARD] = FOUND.lines.map((item) => item.id);

const Body = CastingCallTool.component;
const mount = () => render(
  <MemoryRouter initialEntries={['/book/b1/chapter/c1']}>
    <Routes><Route path="/book/:bookId/chapter/:chapterId" element={<Body />} /></Routes>
  </MemoryRouter>,
);
const open = async () => {
  mount();
  await screen.findByTestId(`quote-${WHO}`);
};
const quote = (id: string) => screen.getByTestId(`quote-${id}`);
const choices = () => screen.getByRole('dialog');
const pick = (name: string) => fireEvent.click(within(choices()).getByRole('button', { name }));
const acceptButton = () => screen.getByRole('button', { name: /^Accept/ });

describe('Casting Call', () => {
  beforeEach(() => {
    vi.mocked(api.fetchCastingSuggestions).mockReset().mockResolvedValue(FOUND);
    vi.mocked(api.fetchScriptView).mockReset().mockResolvedValue(script);
    vi.mocked(api.acceptCastingSuggestions).mockReset().mockResolvedValue({ applied: 2, skipped: 0, created_characters: ['Jane'] });
    reloadBook.mockClear();
  });

  it('is a real tool in the registry, also on a phone', () => {
    const entry = directorsConsoleTools.find((tool) => tool.id === 'casting-call');
    expect(entry).toBe(CastingCallTool);
    expect(entry?.demoPlaceholder).toBe(false);
    expect(entry?.phone).toBe(true);
  });

  it('marks each quotation in the chapter text and changes nothing by opening', async () => {
    await open();

    expect(quote(WHO)).toHaveTextContent(/^“Who goes there\?”$/);
    expect(quote(NOBODY)).toHaveTextContent(/^“Nobody,”$/);
    expect(quote(NOBODY)).toHaveAccessibleName('“Nobody,” Jane. Change speaker');
    expect(quote(HEARD)).toHaveTextContent('Unsure');
    expect(quote(HEARD)).toHaveClass('casting-quote--unsure');
    expect(screen.getByTestId('line-s2')).toHaveTextContent('🌧 “Nobody,” Jane replied.');
    expect(screen.getByRole('list', { name: 'Suggested speakers' })).toHaveTextContent('Marcus2 lines, 1 unsure · in cast');
    expect(api.acceptCastingSuggestions).not.toHaveBeenCalled();
  });

  it('leaves the unsure line out of Accept', async () => {
    await open();
    expect(acceptButton()).toHaveTextContent('Accept 2 lines');

    fireEvent.click(acceptButton());

    await waitFor(() => expect(api.acceptCastingSuggestions).toHaveBeenCalledWith('c1', [WHO, NOBODY], {}));
  });

  it('offers the likely speakers first and ends with Other, which holds the rest of the cast', async () => {
    await open();
    fireEvent.click(quote(HEARD));

    const likely = within(choices()).getByRole('group', { name: 'Likely speakers' });
    expect(within(likely).getAllByRole('button').map((button) => button.textContent)).toEqual(
      ['Marcus', 'Jane', 'No one', 'Other…'],
    );
    expect(within(likely).getByRole('button', { name: 'Marcus' })).toHaveFocus();
    pick('Other…');
    expect(await within(choices()).findByRole('button', { name: 'Captain Hale' })).toBeInTheDocument();
  });

  it('counts an unsure line once a speaker is chosen for it', async () => {
    await open();
    fireEvent.click(quote(HEARD));
    pick('Jane');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(quote(HEARD)).toHaveFocus();
    expect(quote(HEARD)).not.toHaveClass('casting-quote--unsure');
    fireEvent.click(acceptButton());
    await waitFor(() => expect(api.acceptCastingSuggestions).toHaveBeenCalledWith(
      'c1', [WHO, NOBODY, HEARD], { [HEARD]: { name: 'Jane' } },
    ));
  });

  it('takes a typed name, and "No one" leaves a line out', async () => {
    await open();
    fireEvent.click(quote(WHO));
    pick('No one');
    fireEvent.click(quote(NOBODY));
    pick('Other…');
    fireEvent.change(within(choices()).getByRole('textbox', { name: 'New speaker name' }), { target: { value: ' Old Tom ' } });
    pick('Use');

    expect(acceptButton()).toHaveTextContent('Accept 1 line');
    fireEvent.click(acceptButton());
    await waitFor(() => expect(api.acceptCastingSuggestions).toHaveBeenCalledWith(
      'c1', [NOBODY], { [NOBODY]: { name: 'Old Tom' } },
    ));
  });

  it('steps to the next unsure line and closes on Escape', async () => {
    await open();

    fireEvent.click(screen.getByRole('button', { name: 'Next unsure line (1)' }));

    expect(choices()).toHaveAccessibleName('Who says “I heard you,”');
    expect(choices()).toHaveTextContent('The text only says “he”. Marcus was named last.');
    fireEvent.keyDown(choices(), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(quote(HEARD)).toHaveFocus();
  });

  it('after accepting it says what happened, reads the chapter again and refreshes the cast', async () => {
    await open();
    vi.mocked(api.fetchCastingSuggestions).mockResolvedValue({ version: 2, characters: [], lines: [] });

    fireEvent.click(acceptButton());

    expect(await screen.findByText('2 lines cast. New in the cast: Jane.')).toBeInTheDocument();
    expect(await screen.findByText(/No suggestions\./)).toBeInTheDocument();
    expect(api.fetchCastingSuggestions).toHaveBeenCalledTimes(2);
    expect(api.fetchScriptView).toHaveBeenCalledTimes(2);
    expect(reloadBook).toHaveBeenCalledTimes(1);
  });

  it('says so when the chapter changed underneath, and shows the fresh suggestions', async () => {
    await open();
    const changed = Object.assign(new Error('The chapter changed while you were choosing. Look at the suggestions again.'), { status: 409 });
    vi.mocked(api.acceptCastingSuggestions).mockRejectedValue(changed);
    vi.mocked(api.fetchCastingSuggestions).mockResolvedValue({ ...FOUND, characters: [FOUND.characters[0]], lines: [FOUND.lines[0]] });

    fireEvent.click(acceptButton());

    expect(await screen.findByText(/The chapter changed while you were choosing/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId(`quote-${NOBODY}`)).not.toBeInTheDocument());
    expect(reloadBook).not.toHaveBeenCalled();
  });

  it('says when the suggestions could not be loaded', async () => {
    vi.mocked(api.fetchCastingSuggestions).mockRejectedValue(new Error('Request failed'));
    mount();

    expect(await screen.findByRole('alert')).toHaveTextContent('The suggestions could not be loaded.');
  });
});
