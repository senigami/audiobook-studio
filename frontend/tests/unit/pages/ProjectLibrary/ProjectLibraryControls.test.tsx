import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { ProjectLibrary } from '@/pages/ProjectLibrary/ProjectLibraryPage'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'

// M2 (#536): one toolbar row for view, sort, the In progress filter, search
// and New book. The A to Z chip and the card-size slider are gone.
describe('ProjectLibrary toolbar', () => {
    const mockProjects = [
        {
            id: 'project-a',
            name: 'Project Alpha',
            series: 'Series A',
            author: 'Author A',
            // Added last but updated first: Date added and Recent differ.
            created_at: 3000,
            updated_at: 1000,
            cover_image_path: null,
            status: 'rendered'
        },
        {
            id: 'project-z',
            name: 'Project Zulu',
            series: 'Moonlit Saga',
            author: 'Author Z',
            created_at: 2000,
            updated_at: 2000,
            cover_image_path: null,
            status: 'casting'
        }
    ];

    beforeEach(() => {
        global.fetch = vi.fn((url) => {
            if (url === '/api/projects') {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve(mockProjects)
                })
            }
            return Promise.resolve({
                ok: true,
                json: () => Promise.resolve({})
            })
        }) as any
        localStorage.clear()
    })

    const renderLibrary = async () => {
        render(
            <MemoryRouter>
                <ProjectLibrary onSelectProject={vi.fn()} />
            </MemoryRouter>
        )
        await screen.findByRole('heading', { level: 3, name: 'Project Alpha' })
    }

    const bookTitles = () => screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent)

    it('holds view, sort, In progress, search and New book in one labelled group', async () => {
        await renderLibrary()

        const toolbar = screen.getByRole('group', { name: 'Library controls' })
        expect(within(toolbar).getByRole('button', { name: 'Grid view' })).toBeInTheDocument()
        expect(within(toolbar).getByRole('button', { name: 'List view' })).toBeInTheDocument()
        expect(within(toolbar).getByLabelText('Sort books')).toBeInTheDocument()
        expect(within(toolbar).getByRole('button', { name: 'In progress' })).toBeInTheDocument()
        expect(within(toolbar).getByRole('searchbox', { name: 'Search books' })).toBeInTheDocument()
        expect(within(toolbar).getByRole('button', { name: /new book/i })).toBeInTheDocument()
    })

    it('drops the A to Z chip, the card-size slider and the greeting', async () => {
        await renderLibrary()

        expect(screen.queryByRole('button', { name: 'A–Z' })).toBeNull()
        expect(screen.queryByLabelText('Cover size')).toBeNull()
        expect(screen.queryByText(/^Good (morning|afternoon|evening)$/)).toBeNull()
        expect(screen.queryByText('Your audiobook projects')).toBeNull()
        expect(screen.queryByText(/new project/i)).toBeNull()
    })

    it('toggles between grid and list view', async () => {
        await renderLibrary()

        const listToggle = screen.getByRole('button', { name: 'List view' })
        const gridToggle = screen.getByRole('button', { name: 'Grid view' })
        expect(gridToggle).toHaveAttribute('aria-pressed', 'true')
        expect(listToggle).toHaveAttribute('aria-pressed', 'false')

        fireEvent.click(listToggle)

        expect(await screen.findByRole('list')).toHaveClass('project-list-view')
        expect(listToggle).toHaveAttribute('aria-pressed', 'true')
        expect(gridToggle).toHaveAttribute('aria-pressed', 'false')
    })

    it('sorts by recent first, then by title A to Z and Z to A', async () => {
        await renderLibrary()

        // Default is Recent (Zulu was updated last).
        expect(bookTitles()).toEqual(['Project Zulu', 'Project Alpha'])

        const sortSelect = screen.getByLabelText('Sort books')
        fireEvent.change(sortSelect, { target: { value: 'title-asc' } })
        await waitFor(() => expect(bookTitles()).toEqual(['Project Alpha', 'Project Zulu']))

        fireEvent.change(sortSelect, { target: { value: 'title-desc' } })
        await waitFor(() => expect(bookTitles()).toEqual(['Project Zulu', 'Project Alpha']))

        fireEvent.change(sortSelect, { target: { value: 'created-desc' } })
        await waitFor(() => expect(bookTitles()).toEqual(['Project Alpha', 'Project Zulu']))
    })

    it('the In progress filter keeps drafting and casting books and retitles the section', async () => {
        await renderLibrary()
        expect(screen.getByRole('heading', { level: 2, name: 'All books' })).toBeInTheDocument()

        const filter = screen.getByRole('button', { name: 'In progress' })
        expect(filter).toHaveAttribute('aria-pressed', 'false')
        fireEvent.click(filter)

        await waitFor(() => expect(bookTitles()).toEqual(['Project Zulu']))
        expect(filter).toHaveAttribute('aria-pressed', 'true')
        expect(screen.getByRole('heading', { level: 2, name: 'In progress' })).toBeInTheDocument()

        fireEvent.click(filter)
        await waitFor(() => expect(bookTitles()).toEqual(['Project Zulu', 'Project Alpha']))
    })

    it('search matches title, author or series, ignoring case, and says when nothing matches', async () => {
        await renderLibrary()
        const search = screen.getByRole('searchbox', { name: 'Search books' })

        fireEvent.change(search, { target: { value: 'alpha' } })
        await waitFor(() => expect(bookTitles()).toEqual(['Project Alpha']))

        fireEvent.change(search, { target: { value: 'AUTHOR z' } })
        await waitFor(() => expect(bookTitles()).toEqual(['Project Zulu']))

        fireEvent.change(search, { target: { value: 'moonlit' } })
        await waitFor(() => expect(bookTitles()).toEqual(['Project Zulu']))

        fireEvent.change(search, { target: { value: 'no such book' } })
        expect(await screen.findByText('No matching books')).toBeInTheDocument()
        expect(screen.getByText('Nothing matches \u201cno such book\u201d.')).toBeInTheDocument()

        fireEvent.change(search, { target: { value: '' } })
        await waitFor(() => expect(bookTitles()).toEqual(['Project Zulu', 'Project Alpha']))
    })
})
