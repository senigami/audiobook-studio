import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { BookmarkList } from '@/components/BookmarkList';

describe('BookmarkList', () => {
  it('calls onNavigate with the entry id when a row is clicked', () => {
    const onNavigate = vi.fn();
    render(
      <BookmarkList
        entries={[{ id: 'bm-1', label: 'The reveal' }]}
        onNavigate={onNavigate}
        onRemove={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('listitem').querySelector('.bookmark-list__nav-btn')!);
    expect(onNavigate).toHaveBeenCalledWith('bm-1');
  });

  it('calls onRemove with the entry id when the remove control is clicked, without triggering navigate', () => {
    const onNavigate = vi.fn();
    const onRemove = vi.fn();
    render(
      <BookmarkList
        entries={[{ id: 'bm-1', label: 'The reveal' }]}
        onNavigate={onNavigate}
        onRemove={onRemove}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove bookmark: The reveal' }));
    expect(onRemove).toHaveBeenCalledWith('bm-1');
    expect(onNavigate).not.toHaveBeenCalled();
  });
});
