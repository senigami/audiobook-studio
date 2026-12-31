import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TextWidthControl } from '@/pages/ChapterEditor/components/DirectorsConsole/TextWidthControl';
import { TEXT_WIDTH_STORAGE_KEY } from '@/utils/textWidthPreference';

let resizeTo: (room: number) => void;

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: ResizeObserverCallback) {
      resizeTo = (width) => act(() => callback([{ contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver));
    }
    observe() {}
    disconnect() {}
  });
});

afterEach(() => vi.unstubAllGlobals());

const trigger = () => screen.getByRole('button', { name: 'Text width' });

function renderControl() {
  const canvas = document.createElement('div');
  return { canvas, ...render(<TextWidthControl canvas={canvas} />) };
}

describe('TextWidthControl', () => {
  it('starts at 50 percent, follows the slider and remembers it', async () => {
    const { canvas, unmount } = renderControl();
    expect(canvas.style.getPropertyValue('--text-width')).toBe('0.5');
    await userEvent.click(trigger());
    const slider = screen.getByRole('slider', { name: 'Text width' });
    expect(slider).toHaveFocus();
    fireEvent.change(slider, { target: { value: '80' } });
    expect(canvas.style.getPropertyValue('--text-width')).toBe('0.8');
    expect(screen.getByText('80%')).toBeInTheDocument();
    unmount();

    const next = renderControl();
    expect(next.canvas.style.getPropertyValue('--text-width')).toBe('0.8');
  });

  it.each([['nonsense', '0.5'], ['0', '0'], ['400', '1'], ['', '0.5']])('reads a stored %j as %s', (stored, expected) => {
    localStorage.setItem(TEXT_WIDTH_STORAGE_KEY, stored);
    expect(renderControl().canvas.style.getPropertyValue('--text-width')).toBe(expected);
  });

  it('closes on Escape and gives focus back, and on a click elsewhere', async () => {
    renderControl();
    await userEvent.click(trigger());
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
    await userEvent.click(trigger());
    await userEvent.click(document.body);
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
  });

  it('keeps the keyboard after a click on the percentage', async () => {
    renderControl();
    await userEvent.click(trigger());
    await userEvent.click(screen.getByText('50%'));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it('is dimmed and says why when there is no room, and closes if the room goes away', async () => {
    const { canvas } = renderControl();
    resizeTo(900);
    expect(canvas).toHaveAttribute('data-play-in-margin');
    await userEvent.click(trigger());
    resizeTo(400);
    expect(canvas).not.toHaveAttribute('data-play-in-margin');
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
    expect(trigger()).toHaveAttribute('aria-disabled', 'true');
    expect(trigger()).toHaveAttribute('title', expect.stringContaining('Close the inspector'));
    await userEvent.click(trigger());
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
  });
});
