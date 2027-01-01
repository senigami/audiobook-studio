import { useEffect } from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { RouteRedirect, RouteTransition } from '@/app/RouteTransition';

let go: (path: string) => void = () => undefined;
const mounted: string[] = [];

function Book() {
  const { bookId } = useParams();
  useEffect(() => { mounted.push(bookId!); }, [bookId]);
  return <p>Book {bookId}</p>;
}

function Shell() {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => { go = navigate; });
  return (
    <>
      <output>{location.pathname}</output>
      <RouteTransition location={location} reducedMotion={false}>
        {(pageLocation) => (
          <Routes location={pageLocation}>
            <Route path="/book/:bookId" element={<RouteRedirect to="contents" replace />} />
            <Route path="/book/:bookId/contents" element={<Book />} />
          </Routes>
        )}
      </RouteTransition>
    </>
  );
}

// In steps: a page swap has to be drawn before the next wait can start.
const pass = async (ms: number) => {
  for (let waited = 0; waited < ms; waited += 40) {
    await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(40, ms - waited)); });
  }
};

describe('the page fade between routes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mounted.length = 0;
    render(<MemoryRouter initialEntries={['/book/a/contents']}><Shell /></MemoryRouter>);
  });
  afterEach(() => vi.useRealTimers());

  it('keeps the leaving page on its own address, then shows the page for the newest one', async () => {
    act(() => go('/book/b/contents'));
    expect(screen.getByText('Book a')).toBeInTheDocument();
    await pass(100);
    act(() => go('/book/c/contents'));
    expect(screen.getByText('Book a')).toBeInTheDocument();
    await pass(200);
    expect(screen.getByText('Book c')).toBeInTheDocument();
    expect(mounted).not.toContain('b');
  });

  it('stays on the page when the person comes back before it has left', async () => {
    act(() => go('/book/b/contents'));
    await pass(100);
    act(() => go('/book/a/contents'));
    await pass(500);
    expect(screen.getByText('Book a')).toBeInTheDocument();
    expect(mounted).not.toContain('b');
  });

  it('does not follow the redirect of a page the person has already left', async () => {
    act(() => go('/book/b'));
    await pass(160);
    // The redirect page is up and has sent the person on to the book's contents.
    expect(screen.getByRole('status')).toHaveTextContent('/book/b/contents');
    act(() => go('/book/a'));
    await pass(1000);
    expect(screen.getByRole('status')).toHaveTextContent('/book/a/contents');
    expect(screen.getByText('Book a')).toBeInTheDocument();
  });
});
