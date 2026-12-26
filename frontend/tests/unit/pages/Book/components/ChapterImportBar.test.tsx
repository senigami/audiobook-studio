import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ChapterImportBar } from '@/pages/Book/components/ChapterImportBar';

// #610: the hidden file input is opened by the visible button, so it must not
// take a Tab stop of its own (one Tab press showed no focus at all).
describe('ChapterImportBar', () => {
  it.each([true, false])('keeps the hidden file input out of the Tab order (compact %s)', (compact) => {
    render(<ChapterImportBar onImportFiles={vi.fn()} submitting={false} compact={compact} />);
    expect(screen.getByLabelText('Import manuscript file')).toHaveAttribute('tabindex', '-1');
  });
});
