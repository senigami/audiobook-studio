import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { CastingCallTool } from '@/pages/ChapterEditor/components/DirectorsConsole/CastingCallTool';
import { directorsConsoleTools } from '@/pages/ChapterEditor/components/DirectorsConsole/registry';
import { api, type CastingSuggestions } from '@/api';

// Boundaries only: the network and the book context.
vi.mock('@/api', () => ({
  api: { fetchCastingSuggestions: vi.fn(), acceptCastingSuggestions: vi.fn() },
}));
const reloadBook = vi.fn().mockResolvedValue(undefined);
vi.mock('@/pages/Book/BookDataContext', () => ({
  useBookDataContext: () => ({ reload: reloadBook }),
}));

const line = (id: string, quote: string, name: string, unsure = false): CastingSuggestions['lines'][number] => ({
  id, segment_id: id.split(':')[0], start_offset: 0, end_offset: quote.length, quote, name,
  basis: unsure ? 'pronoun' : 'said_name', unsure,
});

const FOUND: CastingSuggestions = {
  version: 1,
  characters: [
    { name: 'Marcus', character_id: 'c-marcus', line_count: 2, unsure_count: 0 },
    { name: 'Jane', character_id: null, line_count: 2, unsure_count: 1 },
  ],
  lines: [
    line('s1:0:5', '“Who goes there?”', 'Marcus'),
    line('s3:0:9', '“Nobody,”', 'Jane'),
    line('s5:0:14', '“I heard you,”', 'Jane', true),
    line('s6:13:20', '“Stop,”', 'Marcus'),
  ],
};

const Body = CastingCallTool.component;
const open = async () => {
  render(
    <MemoryRouter initialEntries={['/book/b1/chapter/c1']}>
      <Routes><Route path="/book/:bookId/chapter/:chapterId" element={<Body />} /></Routes>
    </MemoryRouter>,
  );
  await screen.findByRole('heading', { name: 'Marcus' });
};
const tick = (name: string) => screen.getByRole('checkbox', { name });
const acceptButton = () => screen.getByRole('button', { name: /^Accept/ });

describe('Casting Call', () => {
  beforeEach(() => {
    vi.mocked(api.fetchCastingSuggestions).mockReset().mockResolvedValue(FOUND);
    vi.mocked(api.acceptCastingSuggestions).mockReset().mockResolvedValue({ applied: 3, skipped: 0, created_characters: ['Jane'] });
    reloadBook.mockClear();
  });

  it('is a real tool in the registry, not a placeholder', () => {
    const entry = directorsConsoleTools.find((tool) => tool.id === 'casting-call');
    expect(entry).toBe(CastingCallTool);
    expect(entry?.demoPlaceholder).toBe(false);
    expect(entry?.group).toBe('tool');
  });

  it('lists the suggested cast by character, says who is new, and assigns nothing by opening', async () => {
    await open();

    const marcus = screen.getByRole('region', { name: 'Marcus' });
    const jane = screen.getByRole('region', { name: 'Jane' });
    expect(within(marcus).getByText('Already in your cast · 2 lines')).toBeInTheDocument();
    expect(within(marcus).getByText('In cast')).toBeInTheDocument();
    expect(within(jane).getByText('Would be added to your cast · 2 lines')).toBeInTheDocument();
    expect(within(jane).getByText('New')).toBeInTheDocument();
    expect(within(marcus).getByText('“Stop,”')).toBeInTheDocument();
    expect(api.fetchCastingSuggestions).toHaveBeenCalledWith('c1');
    expect(api.acceptCastingSuggestions).not.toHaveBeenCalled();
  });

  it('starts with the named lines ticked and the pronoun guess unticked and marked unsure', async () => {
    await open();

    expect(tick('Give “Who goes there?” to Marcus')).toBeChecked();
    expect(tick('Give “Nobody,” to Jane')).toBeChecked();
    expect(tick('Give “I heard you,” to Jane')).not.toBeChecked();
    expect(within(screen.getByRole('region', { name: 'Jane' })).getByText('Unsure')).toBeInTheDocument();
    expect(tick('Accept every line suggested for Jane')).toBePartiallyChecked();
    expect(acceptButton()).toHaveTextContent('Accept 3 lines');
  });

  it('accepts only the lines left ticked, per line and per character', async () => {
    await open();
    fireEvent.click(tick('Accept every line suggested for Marcus'));
    fireEvent.click(tick('Give “I heard you,” to Jane'));
    fireEvent.click(tick('Give “Nobody,” to Jane'));
    expect(acceptButton()).toHaveTextContent('Accept 1 line');

    fireEvent.click(acceptButton());

    await waitFor(() => expect(api.acceptCastingSuggestions).toHaveBeenCalledWith('c1', ['s5:0:14']));
    expect(api.acceptCastingSuggestions).toHaveBeenCalledTimes(1);
  });

  it('rejecting a whole character and everything else leaves nothing to accept', async () => {
    await open();
    fireEvent.click(tick('Accept every line suggested for Marcus'));
    fireEvent.click(tick('Give “Nobody,” to Jane'));

    expect(acceptButton()).toBeDisabled();
    fireEvent.click(acceptButton());
    expect(api.acceptCastingSuggestions).not.toHaveBeenCalled();
  });

  it('after accepting it says what happened, reads the chapter again and refreshes the cast', async () => {
    await open();
    vi.mocked(api.fetchCastingSuggestions).mockResolvedValue({ version: 1, characters: [], lines: [] });

    fireEvent.click(acceptButton());

    expect(await screen.findByText('3 lines cast. New in the cast: Jane.')).toBeInTheDocument();
    expect(await screen.findByText(/No suggestions\./)).toBeInTheDocument();
    expect(api.fetchCastingSuggestions).toHaveBeenCalledTimes(2);
    expect(reloadBook).toHaveBeenCalledTimes(1);
  });

  it('says so when the chapter changed underneath, and shows the fresh suggestions', async () => {
    await open();
    const changed = Object.assign(new Error('The chapter changed while you were choosing. Look at the suggestions again.'), { status: 409 });
    vi.mocked(api.acceptCastingSuggestions).mockRejectedValue(changed);
    vi.mocked(api.fetchCastingSuggestions).mockResolvedValue({ ...FOUND, characters: [FOUND.characters[0]], lines: [FOUND.lines[0]] });

    fireEvent.click(acceptButton());

    expect(await screen.findByText(/The chapter changed while you were choosing/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Jane' })).not.toBeInTheDocument());
    expect(reloadBook).not.toHaveBeenCalled();
  });

  it('says when the suggestions could not be loaded', async () => {
    vi.mocked(api.fetchCastingSuggestions).mockRejectedValue(new Error('Request failed'));
    render(
      <MemoryRouter initialEntries={['/book/b1/chapter/c1']}>
        <Routes><Route path="/book/:bookId/chapter/:chapterId" element={<Body />} /></Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('The suggestions could not be loaded.');
  });
});
