import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { GlobalQueue } from '@/components/queue/GlobalQueue'
import { api } from '@/api'

vi.mock('@/api', () => ({
    api: {
        reorderProcessingQueue: vi.fn().mockResolvedValue({}),
        removeProcessingQueue: vi.fn().mockResolvedValue({}),
        clearProcessingQueue: vi.fn().mockResolvedValue({}),
        clearCompletedJobs: vi.fn().mockResolvedValue({}),
        toggleQueuePause: vi.fn().mockResolvedValue({}),
        cancelChapterGeneration: vi.fn().mockResolvedValue({}),
    }
}))

const queued = (id: string, title: string) => ({ id, status: 'queued', chapter_title: title, project_name: 'P', split_part: 0 })
const jobs = [queued('job-a', 'Chapter A'), queued('job-b', 'Chapter B'), queued('job-c', 'Chapter C')]

const handles = () => screen.getAllByRole('button', { name: /^Drag to reorder / }).map(h => h.closest('li') as HTMLElement)
const liveRegion = () => document.querySelector('[role="status"][aria-live="polite"]') as HTMLElement

describe('GlobalQueue keyboard reorder', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        window.scrollTo = vi.fn()
    })

    it('ArrowDown swaps with the next job, commits the new order and announces it', async () => {
        render(<GlobalQueue queue={jobs as any[]} />)
        fireEvent.keyDown(handles()[0], { key: 'ArrowDown', altKey: true })
        await waitFor(() => expect(api.reorderProcessingQueue).toHaveBeenCalledWith(['job-b', 'job-a', 'job-c']))
        expect(api.reorderProcessingQueue).toHaveBeenCalledTimes(1)
        expect(liveRegion()).toHaveTextContent('Moved down to position 2 of 3')
    })

    it('ArrowUp on the first job does not move or commit and says it is already first', async () => {
        render(<GlobalQueue queue={jobs as any[]} />)
        fireEvent.keyDown(handles()[0], { key: 'ArrowUp', altKey: true })
        expect(liveRegion()).toHaveTextContent('Already first in the queue')
        fireEvent.keyDown(handles()[2], { key: 'ArrowDown', altKey: true })
        expect(liveRegion()).toHaveTextContent('Already last in the queue')
        await Promise.resolve()
        expect(api.reorderProcessingQueue).not.toHaveBeenCalled()
    })

    it('plain arrows without Option do not reorder', async () => {
        render(<GlobalQueue queue={jobs as any[]} />)
        fireEvent.keyDown(handles()[0], { key: 'ArrowDown' })
        await Promise.resolve()
        expect(api.reorderProcessingQueue).not.toHaveBeenCalled()
    })

    it.each([
        ['ArrowDown', 0, 'Chapter A'],
        ['ArrowUp', 2, 'Chapter C'],
    ])('keeps keyboard focus on the moved job row (%s)', async (key, index, title) => {
        render(<GlobalQueue queue={jobs as any[]} />)
        const handle = handles()[index]
        handle.focus()
        fireEvent.keyDown(handle, { key, altKey: true })
        await waitFor(() => expect(api.reorderProcessingQueue).toHaveBeenCalled())
        const row = screen.getByText(title).closest('li') as HTMLElement
        expect(document.activeElement).toBe(row)
    })

    it('a queue update that lands before the server commits does not snap the moved job back', async () => {
        let resolveCommit: (v: unknown) => void = () => {}
        vi.mocked(api.reorderProcessingQueue).mockImplementationOnce(() => new Promise(r => { resolveCommit = r }))
        const { rerender } = render(<GlobalQueue queue={jobs as any[]} />)
        fireEvent.keyDown(handles()[0], { key: 'ArrowDown', altKey: true })
        await waitFor(() => expect(api.reorderProcessingQueue).toHaveBeenCalled())
        // A live queue broadcast still carries the old server order.
        rerender(<GlobalQueue queue={jobs.map(j => ({ ...j })) as any[]} />)
        const order = Array.from(document.querySelectorAll('li')).map(li => within(li).queryByText(/^Chapter [ABC]$/)?.textContent)
        expect(order).toEqual(['Chapter B', 'Chapter A', 'Chapter C'])
        resolveCommit({})
    })
})
