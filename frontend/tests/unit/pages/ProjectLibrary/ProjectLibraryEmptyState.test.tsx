import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock the hook so we can control the projects list
const mockHook = vi.fn()
vi.mock('@/hooks/useProjectLibrary', () => ({
  useProjectLibrary: () => mockHook(),
}))

// Stub sub-components that make API calls
vi.mock('@/pages/ProjectLibrary/components/LibraryBookCard', () => ({
  LibraryBookCard: () => <div data-testid="project-card" />,
}))
vi.mock('@/pages/ProjectLibrary/components/LibraryToolbar', () => ({
  LibraryToolbar: () => <div />,
}))
vi.mock('@/pages/ProjectLibrary/components/ProjectListView', () => ({
  ProjectListView: () => <div />,
}))

import { ProjectLibrary } from '@/pages/ProjectLibrary/ProjectLibraryPage'

function baseHookReturn(overrides = {}) {
  return {
    projects: [],
    loading: false,
    showModal: false,
    setShowModal: vi.fn(),
    title: '',
    setTitle: vi.fn(),
    series: '',
    setSeries: vi.fn(),
    author: '',
    setAuthor: vi.fn(),
    coverPreview: null,
    submitting: false,
    isDragging: false,
    fileInputRef: { current: null },
    hoveredProjectId: null,
    setHoveredProjectId: vi.fn(),
    deleteModal: { isOpen: false, projectId: null, projectName: null },
    setDeleteModal: vi.fn(),
    handleCoverChange: vi.fn(),
    handleDragOver: vi.fn(),
    handleDragLeave: vi.fn(),
    handleDrop: vi.fn(),
    handleCreateProject: vi.fn(),
    handleDeleteClick: vi.fn(),
    confirmDelete: vi.fn(),
    viewMode: 'grid' as const,
    setViewMode: vi.fn(),
    sortOption: 'recent' as const,
    setSortOption: vi.fn(),
    sortedProjects: [],
    statusFilter: 'all' as const,
    searchQuery: '',
    setSearchQuery: vi.fn(),
    setStatusFilter: vi.fn(),
    filteredProjects: [],
    ...overrides,
  }
}

function wrap(ui: React.ReactNode) {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

describe('ProjectLibrary empty-state branch (Q12)', () => {
  beforeEach(() => {
    mockHook.mockReset()
  })

  it('opens the create modal when the empty-state CTA is clicked', () => {
    const setShowModal = vi.fn()
    mockHook.mockReturnValue(baseHookReturn({ projects: [], setShowModal }))
    wrap(<ProjectLibrary />)
    fireEvent.click(screen.getByRole('button', { name: /new book/i }))
    expect(setShowModal).toHaveBeenCalledWith(true)
  })
})

describe('empty library page heading (#321)', () => {
  it('has one level-1 heading even with no books', () => {
    mockHook.mockReturnValue(baseHookReturn({ projects: [] }))
    wrap(<ProjectLibrary />)
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 1, name: 'Library' })).toBeInTheDocument()
  })
})

describe('empty library entry motion (U14)', () => {
  it('the empty page root has no entry animation of its own; the shared route transition is the only one', () => {
    mockHook.mockReturnValue(baseHookReturn({ projects: [] }))
    const { container } = wrap(<ProjectLibrary />)
    expect(container.querySelector('.project-library-empty-page')).not.toBeNull()
    expect(container.querySelector('.animate-in')).toBeNull()
  })
})

describe('first-run checklist (U13)', () => {
  it('shows three steps and the manuscript step opens the create modal', () => {
    const setShowModal = vi.fn()
    mockHook.mockReturnValue(baseHookReturn({ projects: [], setShowModal }))
    wrap(<ProjectLibrary />)
    expect(screen.getByRole('heading', { name: 'Get started' })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    fireEvent.click(screen.getByRole('button', { name: /add a manuscript/i }))
    expect(setShowModal).toHaveBeenCalledWith(true)
  })

  it('is gone once the library has a project', () => {
    const project = { id: 'p1', name: 'Book', created_at: 0, updated_at: 0 }
    mockHook.mockReturnValue(baseHookReturn({ projects: [project], sortedProjects: [project], filteredProjects: [project] }))
    wrap(<ProjectLibrary />)
    expect(screen.queryByRole('heading', { name: 'Get started' })).toBeNull()
    expect(screen.queryByRole('button', { name: /add a manuscript/i })).toBeNull()
  })

  it('Pick a voice is done only when a voice is ready, else it opens Voices', () => {
    mockHook.mockReturnValue(baseHookReturn({ projects: [] }))
    const onOpenVoices = vi.fn()
    const { unmount } = wrap(<ProjectLibrary speakerProfiles={[{ name: 'A', is_ready: false } as any]} onOpenVoices={onOpenVoices} />)
    expect(screen.queryByText('Done')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /pick a voice/i }))
    expect(onOpenVoices).toHaveBeenCalled()
    unmount()
    wrap(<ProjectLibrary speakerProfiles={[{ name: 'A', is_ready: true } as any]} />)
    expect(screen.getByText('Done')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /pick a voice/i })).toBeNull()
  })
})
