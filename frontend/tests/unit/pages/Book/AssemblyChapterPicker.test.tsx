import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AssemblyChapterPicker } from '@/pages/Book/components/AssemblyChapterPicker';
import type { Chapter } from '@/types';

function makeChapter(overrides: Partial<Chapter>): Chapter {
  return {
    id: 'chapter-1',
    project_id: 'book-1',
    title: 'Chapter One',
    text_content: '',
    speaker_profile_name: null,
    sort_order: 1,
    audio_status: 'unprocessed',
    audio_file_path: null,
    text_last_modified: null,
    audio_generated_at: null,
    char_count: 0,
    word_count: 0,
    sent_count: 0,
    predicted_audio_length: 0,
    audio_length_seconds: 0,
    ...overrides,
  };
}

describe('AssemblyChapterPicker', () => {
  it('allows only rendered chapters and confirms the selected ids', () => {
    const onToggleChapter = vi.fn();
    const onSelectAllRendered = vi.fn();
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const chapters = [
      makeChapter({ id: 'rendered', title: 'Rendered Chapter', audio_status: 'done', audio_length_seconds: 75 }),
      makeChapter({ id: 'draft', title: 'Draft Chapter', audio_status: 'unprocessed' }),
    ];

    render(
      <AssemblyChapterPicker
        chapters={chapters}
        selectedChapterIds={new Set(['rendered'])}
        onToggleChapter={onToggleChapter}
        onSelectAllRendered={onSelectAllRendered}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );

    const renderedCheckbox = screen.getAllByRole('checkbox')[0];
    const draftCheckbox = screen.getAllByRole('checkbox')[1];
    expect(renderedCheckbox).toBeChecked();
    expect(draftCheckbox).toBeDisabled();
    expect(screen.queryByText('Rendered')).not.toBeInTheDocument();
    expect(screen.getByText('Not rendered yet')).toBeInTheDocument();

    fireEvent.click(renderedCheckbox);
    expect(onToggleChapter).toHaveBeenCalledWith('rendered');

    fireEvent.click(screen.getByRole('button', { name: /Select all rendered/i }));
    expect(onSelectAllRendered).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Assembly' }));
    expect(onConfirm).toHaveBeenCalled();
  });

  it('keeps focus on Confirm Assembly while sending, and ignores a second click', () => {
    const onConfirm = vi.fn();
    const props = {
      chapters: [makeChapter({ id: 'a', audio_status: 'done' })], selectedChapterIds: new Set(['a']),
      onToggleChapter: vi.fn(), onSelectAllRendered: vi.fn(), onCancel: vi.fn(), onConfirm,
    };
    const { rerender } = render(<AssemblyChapterPicker {...props} />);
    const confirm = screen.getByRole('button', { name: 'Confirm Assembly' });
    confirm.focus();
    rerender(<AssemblyChapterPicker {...props} submitting />);
    expect(confirm).toBeEnabled();
    expect(confirm).toHaveAttribute('aria-disabled', 'true');
    expect(confirm).toHaveFocus();
    fireEvent.click(confirm);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('turns Confirm Assembly off when the only ticked chapter has left the book', () => {
    render(<AssemblyChapterPicker
      chapters={[makeChapter({ id: 'a', audio_status: 'done' })]} selectedChapterIds={new Set(['deleted'])}
      onToggleChapter={vi.fn()} onSelectAllRendered={vi.fn()} onCancel={vi.fn()} onConfirm={vi.fn()}
    />);
    expect(screen.getByRole('button', { name: 'Confirm Assembly' })).toBeDisabled();
  });

  it('offers a changed chapter that still has audio and says when the old audio is used', () => {
    const changed = { audio_file_path: 'chapter.wav', audio_generated_at: 10, text_last_modified: 20 };
    const props = {
      chapters: [
        makeChapter({ id: 'changed', title: 'Changed', ...changed }),
        makeChapter({ id: 'gone', title: 'Changed, audio gone', ...changed, audio_file_path: null }),
        makeChapter({ id: 'broken', title: 'Broken', audio_status: 'error' }),
      ],
      onToggleChapter: vi.fn(), onSelectAllRendered: vi.fn(), onCancel: vi.fn(), onConfirm: vi.fn(),
    };
    const { rerender } = render(<AssemblyChapterPicker {...props} selectedChapterIds={new Set()} />);
    const [first, second, third] = screen.getAllByRole('checkbox');
    expect(first).toBeEnabled();
    expect(first).toHaveAccessibleName(/Changed since it was rendered$/);
    expect(second).toBeDisabled();
    expect(third).toHaveAccessibleName(/The last render failed/);

    rerender(<AssemblyChapterPicker {...props} selectedChapterIds={new Set(['changed'])} />);
    expect(screen.getByText('Changed since it was rendered. Uses the old audio.')).toBeInTheDocument();
  });
});
