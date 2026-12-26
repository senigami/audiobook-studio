import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { ProjectLibrary } from '@/pages/ProjectLibrary/ProjectLibraryPage'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { addBookmark, _resetCache } from '@/store/bookmarks'

describe('ProjectLibrary', () => {
    beforeEach(() => {
        global.fetch = vi.fn((url, options) => {
            if (url === '/api/projects') {
                if (options?.method === 'POST') {
                    return Promise.resolve({
                        ok: true,
                        json: () => Promise.resolve({ status: 'success', project_id: '123' })
                    })
                }
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve([
                        {
                            id: 'project-1',
                            name: 'Test Project',
                            series: 'Test Series',
                            author: 'Test Author',
                            // Noon UTC on distinct known dates so the formatted output is
                            // stable across local timezones and Created/Updated map to
                            // visibly different, verifiable calendar dates.
                            created_at: 1709985600, // 2024-03-09T12:00:00Z
                            updated_at: 1713182400, // 2024-04-15T12:00:00Z
                            cover_image_path: null
                        }
                    ])
                })
            }
            if (url.startsWith('/api/projects/project-1')) {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({ status: 'success' })
                })
            }
            return Promise.resolve({
                ok: true,
                json: () => Promise.resolve({})
            })
        }) as any
    })

    it('grid shows the cover-first book: title, author and status under the cover, no card body (M2, #536)', async () => {
        render(
            <MemoryRouter>
                <ProjectLibrary onSelectProject={vi.fn()} />
            </MemoryRouter>
        )

        const card = await screen.findByTestId('library-book-project-1')
        expect(within(card).getByRole('heading', { level: 3, name: 'Test Project' })).toBeInTheDocument()
        expect(within(card).getByText('Test Author')).toBeInTheDocument()
        expect(within(card).getByRole('button', { name: 'Open Test Project' })).toBeInTheDocument()
        // The old card body (dates, a Details button) is gone; Details lives in the menu.
        expect(within(card).queryByText(/^Updated /)).toBeNull()
        expect(within(card).queryByRole('button', { name: 'Details' })).toBeNull()
    })

    it('the page root has no entry animation of its own; the shared route transition is the only one (U14)', async () => {
        const { container } = render(
            <MemoryRouter>
                <ProjectLibrary onSelectProject={vi.fn()} />
            </MemoryRouter>
        )

        await screen.findByTestId('library-book-project-1')
        expect(container.querySelector('.project-library-page')).not.toBeNull()
        expect(container.querySelector('.animate-in')).toBeNull()
    })

    it('opening a book from its cover calls onSelectProject', async () => {
        const onSelect = vi.fn()
        render(
            <MemoryRouter>
                <ProjectLibrary onSelectProject={onSelect} />
            </MemoryRouter>
        )

        fireEvent.click(await screen.findByRole('button', { name: 'Open Test Project' }))
        expect(onSelect).toHaveBeenCalledWith('project-1')
    })

    it('opens create modal', async () => {
        render(
            <MemoryRouter>
                <ProjectLibrary onSelectProject={vi.fn()} />
            </MemoryRouter>
        )
        const createBtn = await screen.findByRole('button', { name: /New book/i })
        fireEvent.click(createBtn)

        expect(await screen.findByRole('heading', { name: 'New book' })).toBeInTheDocument()
        expect(screen.getByText('Title *')).toBeInTheDocument()
    })

    it('Escape closes the create dialog and returns focus to its button', async () => {
        render(
            <MemoryRouter>
                <ProjectLibrary onSelectProject={vi.fn()} />
            </MemoryRouter>
        )
        const createBtn = await screen.findByRole('button', { name: /New book/i })
        createBtn.focus()
        fireEvent.click(createBtn)
        expect((await screen.findByRole('dialog')).contains(document.activeElement)).toBe(true)

        fireEvent.keyDown(document, { key: 'Escape' })
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
        expect(document.activeElement).toBe(createBtn)
    })
})

describe('ProjectLibrary library-wide bookmarks panel', () => {
    beforeEach(() => {
        localStorage.clear()
        _resetCache()
        global.fetch = vi.fn((url) => {
            if (url === '/api/projects') {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve([
                        {
                            id: 'book-1',
                            name: 'The Whispering Vale',
                            series: null,
                            author: null,
                            created_at: 1709985600,
                            updated_at: 1713182400,
                            cover_image_path: null,
                        },
                        {
                            id: 'book-2',
                            name: 'Ashes of Meridian',
                            series: null,
                            author: null,
                            created_at: 1709985600,
                            updated_at: 1713182400,
                            cover_image_path: null,
                        },
                    ])
                })
            }
            return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
        }) as any
    })

    it('shows bookmarks from every book, each labeled with its book title', async () => {
        addBookmark({ bookId: 'book-1', chapterId: 'ch-1', label: 'The reveal' })
        addBookmark({ bookId: 'book-2', chapterId: 'ch-9', label: 'The ambush' })

        render(
            <MemoryRouter>
                <ProjectLibrary onSelectProject={vi.fn()} />
            </MemoryRouter>
        )

        await screen.findByText('The reveal')

        expect(screen.getByText('The reveal')).toBeInTheDocument()
        expect(screen.getByText('The ambush')).toBeInTheDocument()
        // Book title shown as secondary context on each row
        expect(screen.getAllByText('The Whispering Vale').length).toBeGreaterThan(0)
        expect(screen.getAllByText('Ashes of Meridian').length).toBeGreaterThan(0)
    })

    it('navigates to the bookmarked book/chapter when a row is clicked', async () => {
        addBookmark({ bookId: 'book-1', chapterId: 'ch-1', label: 'The reveal' })

        render(
            <MemoryRouter initialEntries={['/']}>
                <Routes>
                    <Route path="/" element={<ProjectLibrary onSelectProject={vi.fn()} />} />
                    <Route path="/book/:bookId/chapter/:chapterId" element={<div>Chapter workspace</div>} />
                </Routes>
            </MemoryRouter>
        )

        await screen.findByText('The reveal')
        fireEvent.click(screen.getByRole('listitem').querySelector('.bookmark-list__nav-btn')!)

        expect(await screen.findByText('Chapter workspace')).toBeInTheDocument()
    })
})
