import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { StatusBar } from '../../../../../../src/pages/ChapterEditor/components/DirectorsConsole/StatusBar';

describe('StatusBar render button', () => {
  it('is quiet when nothing changed since the last render', () => {
    render(<StatusBar onRender={() => {}} renderQuiet />);
    const button = screen.getByTestId('render-chapter');
    expect(button.classList.contains('btn-ghost')).toBe(true);
    expect(button.classList.contains('btn-primary')).toBe(false);
  });

  it('is filled when there is something to render', () => {
    render(<StatusBar onRender={() => {}} />);
    expect(screen.getByTestId('render-chapter').classList.contains('btn-primary')).toBe(true);
  });
});
