import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';
import { BookInfoCard } from '@/pages/Book/components/BookInfoCard';
import type { Project } from '@/types';

const baseProject: Project = {
  id: 'book-1',
  name: 'Book One',
  series: null,
  author: 'Author One',
  speaker_profile_name: null,
  cover_image_path: null,
  created_at: 1710000000,
  updated_at: 1710000000,
};

function renderCard(overrides?: Partial<ComponentProps<typeof BookInfoCard>>) {
  return render(
    <BookInfoCard
      project={baseProject}
      totalRuntime={3600}
      totalPredicted={5400}
      hasRendered={true}
      hasUnrendered={true}
      onUpdateProject={async () => true}
      {...overrides}
    />,
  );
}

describe('BookInfoCard metadata', () => {
  it('shows the series steppers while editing when the book number is unset', async () => {
    renderCard({ project: { ...baseProject, series: 'Aurora Cycle', series_position: null } });

    fireEvent.click(screen.getByRole('button', { name: 'Add series number' }));

    expect(await screen.findByRole('button', { name: 'Decrease series position' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Increase series position' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Series position' })).toHaveValue('');
  });

  it('allows the title to be edited in place', async () => {
    renderCard();

    fireEvent.click(screen.getByText('Book One'));

    expect(await screen.findByRole('textbox')).toHaveValue('Book One');
  });
});
