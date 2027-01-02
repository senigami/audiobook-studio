import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { useProjectLibrary } from '@/hooks/useProjectLibrary';
import { api } from '@/api';

vi.mock('@/api', () => ({
  api: {
    fetchProjects: vi.fn(),
    createProject: vi.fn(),
    listTemplates: vi.fn(),
    createProjectFromTemplate: vi.fn(),
    updateProject: vi.fn(),
  },
}));

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => ({
  ...(await vi.importActual('react-router-dom')),
  useNavigate: () => mockNavigate,
}));

const saga = { id: 'a'.repeat(32), name: 'Saga setup', created_at: 1, series: 'The Saga', author: 'A. Writer', chapter_count: 2, cast_count: 1 };
const wrapper = ({ children }: { children: React.ReactNode }) => <MemoryRouter>{children}</MemoryRouter>;

const openSheet = async () => {
  const hook = renderHook(() => useProjectLibrary(), { wrapper });
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  act(() => hook.result.current.setShowModal(true));
  await waitFor(() => expect(hook.result.current.templates).toEqual([saga]));
  return hook;
};

describe('useProjectLibrary templates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.fetchProjects).mockResolvedValue([]);
    vi.mocked(api.listTemplates).mockResolvedValue([saga]);
    vi.mocked(api.createProjectFromTemplate).mockResolvedValue({ status: 'ok', project_id: 'new-book' });
  });

  it('does not ask for templates until the New book sheet opens', async () => {
    const { result } = renderHook(() => useProjectLibrary(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(api.listTemplates).not.toHaveBeenCalled();
  });

  it('fills the empty series and author from the chosen template', async () => {
    const { result } = await openSheet();

    act(() => result.current.chooseTemplate(saga.id));

    expect(result.current.series).toBe('The Saga');
    expect(result.current.author).toBe('A. Writer');
  });

  it('keeps a series the person already typed', async () => {
    const { result } = await openSheet();
    act(() => result.current.setSeries('Side Stories'));

    act(() => result.current.chooseTemplate(saga.id));

    expect(result.current.series).toBe('Side Stories');
  });

  it('starts the book from the template and opens it', async () => {
    const { result } = await openSheet();
    act(() => { result.current.chooseTemplate(saga.id); result.current.setTitle('Book Two'); });

    await act(async () => {
      await result.current.handleCreateProject({ preventDefault: vi.fn() } as unknown as React.FormEvent);
    });

    expect(api.createProjectFromTemplate).toHaveBeenCalledWith(saga.id, {
      name: 'Book Two', series: 'The Saga', author: 'A. Writer', series_position: null,
    });
    expect(api.createProject).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith('/project/new-book');
    expect(result.current.templateId).toBe('');
  });

  it('makes a blank book when no template is chosen', async () => {
    vi.mocked(api.createProject).mockResolvedValue({ status: 'ok', project_id: 'blank' });
    const { result } = await openSheet();
    act(() => result.current.setTitle('Standalone'));

    await act(async () => {
      await result.current.handleCreateProject({ preventDefault: vi.fn() } as unknown as React.FormEvent);
    });

    expect(api.createProject).toHaveBeenCalled();
    expect(api.createProjectFromTemplate).not.toHaveBeenCalled();
  });
});
