import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useRovingTabindex, type RovingOrientation } from '@/hooks/useRovingTabindex';

function List({
  count = 4,
  loop,
  orientation,
  onActivate,
  initialIndex,
  selectionFollowsFocus,
  disabled = [],
}: {
  disabled?: number[];
  count?: number;
  selectionFollowsFocus?: boolean;
  loop?: boolean;
  orientation?: RovingOrientation;
  onActivate?: (index: number) => void;
  initialIndex?: number;
}) {
  const { getItemProps, setActiveIndex } = useRovingTabindex({ itemCount: count, loop, orientation, onActivate, initialIndex, selectionFollowsFocus, isItemDisabled: (i) => disabled.includes(i) });
  return (
    <div role="listbox" aria-label="Lines">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} role="option" aria-selected={false} {...getItemProps(i)}>
          Item {i}
        </div>
      ))}
      <button type="button" onClick={() => setActiveIndex(2)}>Jump to 2</button>
    </div>
  );
}

const tabIndexes = () => screen.getAllByRole('option').map((el) => el.tabIndex);

describe('useRovingTabindex', () => {
  it('starts with exactly one tab stop on the initial item', () => {
    render(<List initialIndex={1} />);
    expect(tabIndexes()).toEqual([-1, 0, -1, -1]);
  });

  it('moves the tab stop and DOM focus with the arrow keys', () => {
    render(<List />);
    const items = screen.getAllByRole('option');
    items[0].focus();
    fireEvent.keyDown(items[0], { key: 'ArrowDown' });
    expect(tabIndexes()).toEqual([-1, 0, -1, -1]);
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(items[1], { key: 'ArrowDown' });
    fireEvent.keyDown(items[2], { key: 'ArrowUp' });
    expect(tabIndexes()).toEqual([-1, 0, -1, -1]);
    expect(document.activeElement).toBe(items[1]);
  });

  it('jumps to the ends with Home and End', () => {
    render(<List />);
    const items = screen.getAllByRole('option');
    fireEvent.keyDown(items[0], { key: 'End' });
    expect(tabIndexes()).toEqual([-1, -1, -1, 0]);
    expect(document.activeElement).toBe(items[3]);
    fireEvent.keyDown(items[3], { key: 'Home' });
    expect(tabIndexes()).toEqual([0, -1, -1, -1]);
    expect(document.activeElement).toBe(items[0]);
  });

  it('clamps at the boundaries by default', () => {
    render(<List />);
    const items = screen.getAllByRole('option');
    fireEvent.keyDown(items[0], { key: 'ArrowUp' });
    expect(tabIndexes()).toEqual([0, -1, -1, -1]);
    fireEvent.keyDown(items[0], { key: 'End' });
    fireEvent.keyDown(items[3], { key: 'ArrowDown' });
    expect(tabIndexes()).toEqual([-1, -1, -1, 0]);
  });

  it('wraps at the boundaries when loop is set', () => {
    render(<List loop />);
    const items = screen.getAllByRole('option');
    fireEvent.keyDown(items[0], { key: 'ArrowUp' });
    expect(tabIndexes()).toEqual([-1, -1, -1, 0]);
    fireEvent.keyDown(items[3], { key: 'ArrowDown' });
    expect(tabIndexes()).toEqual([0, -1, -1, -1]);
  });

  it('ignores left and right on a vertical list and uses them on a horizontal one', () => {
    const { unmount } = render(<List />);
    fireEvent.keyDown(screen.getAllByRole('option')[0], { key: 'ArrowRight' });
    expect(tabIndexes()).toEqual([0, -1, -1, -1]);
    unmount();
    render(<List orientation="horizontal" />);
    fireEvent.keyDown(screen.getAllByRole('option')[0], { key: 'ArrowRight' });
    expect(tabIndexes()).toEqual([-1, 0, -1, -1]);
  });

  it('activates only the focused item on Enter and Space', () => {
    const onActivate = vi.fn();
    render(<List onActivate={onActivate} />);
    const items = screen.getAllByRole('option');
    fireEvent.keyDown(items[0], { key: 'ArrowDown' });
    fireEvent.keyDown(items[1], { key: 'Enter' });
    fireEvent.keyDown(items[1], { key: ' ' });
    expect(onActivate.mock.calls).toEqual([[1], [1]]);
  });

  it('keeps the tab stop in sync with programmatic and pointer focus', () => {
    render(<List />);
    fireEvent.click(screen.getByRole('button', { name: 'Jump to 2' }));
    expect(tabIndexes()).toEqual([-1, -1, 0, -1]);
    expect(document.activeElement).toBe(screen.getAllByRole('option')[2]);
    fireEvent.focus(screen.getAllByRole('option')[3]);
    expect(tabIndexes()).toEqual([-1, -1, -1, 0]);
  });

  it('clamps the tab stop when the list shrinks', () => {
    const { rerender } = render(<List count={4} />);
    fireEvent.keyDown(screen.getAllByRole('option')[0], { key: 'End' });
    rerender(<List count={2} />);
    expect(tabIndexes()).toEqual([-1, 0]);
  });

  // #610: radio groups select on arrow keys (APG radio pattern).
  it('activates the item it moves to when selection follows focus', () => {
    const onActivate = vi.fn();
    render(<List onActivate={onActivate} selectionFollowsFocus />);
    const options = screen.getAllByRole('option');
    options[0].focus();
    fireEvent.keyDown(options[0], { key: 'ArrowDown' });
    expect(onActivate).toHaveBeenLastCalledWith(1);
    fireEvent.keyDown(options[1], { key: 'End' });
    expect(onActivate).toHaveBeenLastCalledWith(3);
  });

  it('leaves selection to Enter and Space by default', () => {
    const onActivate = vi.fn();
    render(<List onActivate={onActivate} />);
    const options = screen.getAllByRole('option');
    options[0].focus();
    fireEvent.keyDown(options[0], { key: 'ArrowDown' });
    expect(onActivate).not.toHaveBeenCalled();
  });

  it('steps over disabled items with the arrow keys, Home and End', () => {
    const onActivate = vi.fn();
    render(<List count={4} disabled={[0, 1]} onActivate={onActivate} selectionFollowsFocus loop />);
    const options = screen.getAllByRole('option');
    options[2].focus();
    fireEvent.keyDown(options[2], { key: 'ArrowUp' });
    expect(onActivate).toHaveBeenLastCalledWith(3);
    fireEvent.keyDown(options[3], { key: 'Home' });
    expect(onActivate).toHaveBeenLastCalledWith(2);
  });
});
