import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BookStage } from '@/pages/Book/stages/BookStage';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import type { Project } from '@/types';

vi.mock('@/pages/Book/BookDataContext', () => ({
  useBookDataContext: vi.fn(),
}));

const baseProject: Project = {
  id: 'book-1',
  name: 'Book One',
  series: null,
  author: 'Author One',
  speaker_profile_name: null,
  cover_image_path: null,
  description: null,
  created_at: 1710000000,
  updated_at: 1710000000,
};

function mockContext(overrides?: {
  project?: Partial<Project> | null;
  handleUpdateProject?: ReturnType<typeof vi.fn>;
}) {
  const handleUpdateProject = overrides?.handleUpdateProject ?? vi.fn().mockResolvedValue(true);
  const project =
    overrides && 'project' in overrides
      ? overrides.project === null
        ? null
        : { ...baseProject, ...overrides.project }
      : baseProject;

  vi.mocked(useBookDataContext).mockReturnValue({
    actions: { handleUpdateProject },
    project,
    totalRuntime: 3600,
    totalPredicted: 5400,
    hasRendered: true,
    hasUnrendered: false,
    availableAudiobooks: [],
  } as any);

  return { handleUpdateProject };
}

describe('BookStage description card', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('enters edit mode and saves the full expected object shape on blur', async () => {
    const { handleUpdateProject } = mockContext({
      project: {
        name: 'Book One',
        series: 'Aurora Cycle',
        author: 'Author One',
        series_position: 3,
        description: null,
      },
    });

    render(<BookStage />);

    const hero = screen.getByRole('region', { name: 'Book info' });
    fireEvent.click(
      within(hero).getByText(
        'Add a description to give readers and listeners a sense of the story before they dive in.',
      ),
    );

    const textbox = await within(hero).findByRole('textbox', { name: 'Book description' });
    fireEvent.change(textbox, { target: { value: '  A new synopsis.  ' } });
    fireEvent.blur(textbox);

    expect(handleUpdateProject).toHaveBeenCalledWith({
      name: 'Book One',
      series: 'Aurora Cycle',
      author: 'Author One',
      series_position: 3,
      description: 'A new synopsis.',
    });
  });
});
