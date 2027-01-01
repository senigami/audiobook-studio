import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { BookTemplatesCard } from '@/pages/Book/components/BookTemplatesCard';
import { api } from '@/api';
import type { Project } from '@/types';

vi.mock('@/api', () => ({
  api: { listTemplates: vi.fn(), saveProjectTemplate: vi.fn(), deleteTemplate: vi.fn() },
}));

const project = { id: 'p1', name: 'Book One', series: 'The Saga' } as Project;
const saga = { id: 'a'.repeat(32), name: 'Saga setup', created_at: 1, series: 'The Saga', author: null, chapter_count: 2, cast_count: 1 };

describe('BookTemplatesCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listTemplates).mockResolvedValue([saga]);
  });

  it('lists saved templates with what each one holds', async () => {
    render(<BookTemplatesCard project={project} />);

    const group = screen.getByRole('region', { name: 'Templates' });
    expect(await within(group).findByText('Saga setup')).toBeTruthy();
    expect(within(group).getByText('2 chapters · 1 character')).toBeTruthy();
    expect(within(group).getByText(/never holds chapter text or audio/i)).toBeTruthy();
  });

  it('saves this book under the name typed, suggesting the series', async () => {
    vi.mocked(api.listTemplates).mockResolvedValue([]);
    vi.mocked(api.saveProjectTemplate).mockResolvedValue({ status: 'ok', template: { ...saga, name: 'Saga books' } });
    const user = userEvent.setup();
    render(<BookTemplatesCard project={project} />);

    await user.click(screen.getByRole('button', { name: 'Save this book as a template' }));
    const name = screen.getByLabelText('Template name');
    expect(name).toHaveValue('The Saga template');
    await user.clear(name);
    await user.type(name, 'Saga books');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(api.saveProjectTemplate).toHaveBeenCalledWith('p1', 'Saga books');
    expect(await screen.findByText('Saga books')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/Saved "Saga books"/);
  });

  it('deletes a template and takes it off the list', async () => {
    vi.mocked(api.deleteTemplate).mockResolvedValue({ status: 'ok' });
    const user = userEvent.setup();
    render(<BookTemplatesCard project={project} />);

    await user.click(await screen.findByRole('button', { name: 'Delete template Saga setup' }));

    expect(api.deleteTemplate).toHaveBeenCalledWith(saga.id);
    expect(screen.queryByText('Saga setup')).toBeNull();
  });

  it('says why when a save is refused', async () => {
    vi.mocked(api.saveProjectTemplate).mockRejectedValue(new Error('A template needs a name'));
    const user = userEvent.setup();
    render(<BookTemplatesCard project={project} />);

    await user.click(screen.getByRole('button', { name: 'Save this book as a template' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect((await screen.findByRole('status')).textContent).toBe('A template needs a name');
  });
});
