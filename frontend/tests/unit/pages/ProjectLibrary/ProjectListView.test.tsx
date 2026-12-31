import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { ProjectListView } from '@/pages/ProjectLibrary/components/ProjectListView';
import type { Project } from '@/types';

const project = (id: string, name: string): Project => ({
  id,
  name,
  series: null,
  series_position: null,
  author: null,
  speaker_profile_name: null,
  cover_image_path: null,
  created_at: 0,
  updated_at: 0,
});

describe('ProjectListView row menus (#501)', () => {
  it('names each row in its overflow menu so the buttons are told apart', () => {
    render(
      <ProjectListView
        projects={[project('p1', 'The Whispering Vale'), project('p2', 'Ember Road')]}
        onSelect={vi.fn()}
        onOpenDetails={vi.fn()}
        onDelete={vi.fn()}
        formatDate={() => 'today'}
      />,
    );

    expect(screen.getByRole('button', { name: 'More actions for The Whispering Vale' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'More actions for Ember Road' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
  });
});
