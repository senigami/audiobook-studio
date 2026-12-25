import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { ResyncPreviewModal } from '@/pages/ChapterEditor/components/ResyncPreviewModal';

describe('ResyncPreviewModal', () => {
  const mockData = {
    total_segments_before: 10,
    total_segments_after: 12,
    preserved_assignments_count: 8,
    lost_assignments_count: 2,
    affected_character_names: ['Char 1'],
    is_destructive: true
  };

  it('renders diff data and handles confirm', () => {
    const onConfirm = vi.fn();
    render(
      <ResyncPreviewModal
        isOpen={true}
        data={{ ...mockData, is_destructive: false } as any}
        loading={false}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />
    );

    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('8')).toBeInTheDocument();
    
    fireEvent.click(screen.getByText('Commit and Queue'));
    expect(onConfirm).toHaveBeenCalled();
  });

  it('words the dialog as a commit: title, Commit Only and Commit and Queue (U11)', () => {
    render(
      <ResyncPreviewModal
        isOpen={true}
        data={{ ...mockData, is_destructive: false } as any}
        loading={false}
        onConfirm={vi.fn()}
        onApply={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    expect(screen.getByRole('heading', { name: 'Commit These Changes?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Commit Only' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Commit and Queue' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.queryByText('Apply and render')).toBeNull();
  });

  it('lists the lines that lose their voice and the lines that will re-render', () => {
    const onApply = vi.fn();
    render(
      <ResyncPreviewModal
        isOpen={true}
        data={{
          ...mockData,
          lost_assignments: [{ segment_id: 's1', text: 'He lied.', character_name: 'Villain' }],
          changed_lines: [{ text: 'She said so.', kind: 'new' }],
          unchanged_lines_count: 9,
        }}
        loading={false}
        onConfirm={vi.fn()}
        onApply={onApply}
        onCancel={vi.fn()}
      />
    );

    expect(screen.getByText('He lied.')).toBeInTheDocument();
    expect(screen.getByText('Villain', { selector: '.resync-modal-line .resync-modal-affected-chip' })).toBeInTheDocument();
    expect(screen.getByText('She said so.')).toBeInTheDocument();
    expect(screen.getByText(/1 line gets a new render/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Commit Only'));
    expect(onApply).toHaveBeenCalled();
  });

  it('handles cancel', () => {
    const onCancel = vi.fn();
    render(
      <ResyncPreviewModal
        isOpen={true}
        data={{ ...mockData, is_destructive: false } as any}
        loading={false}
        onConfirm={vi.fn()}
        onCancel={onCancel}
      />
    );

    fireEvent.click(screen.getByText('Cancel'));
    expect(onCancel).toHaveBeenCalled();
  });
});
