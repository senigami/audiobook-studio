import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ActionMenu } from '@/components/ui/ActionMenu'
import { describe, it, expect, vi } from 'vitest'
import { Trash2, Settings } from 'lucide-react'

describe('ActionMenu', () => {
    it('names the trigger after the entity, defaulting to the plain label', () => {
        const { unmount } = render(<ActionMenu onDelete={vi.fn()} entityLabel="Chapter 3" />)
        expect(screen.getByRole('button', { name: 'More actions for Chapter 3' })).toBeTruthy()
        unmount()
        render(<ActionMenu onDelete={vi.fn()} />)
        expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy()
    })

    it('gives each open menu its own id', async () => {
        render(<><ActionMenu onDelete={vi.fn()} entityLabel="A" /><ActionMenu onDelete={vi.fn()} entityLabel="B" /></>)
        fireEvent.click(screen.getByRole('button', { name: 'More actions for A' }))
        fireEvent.click(await screen.findByRole('button', { name: 'More actions for B' }))
        const menus = await screen.findAllByText(/Delete Project/i)
        const ids = menus.map(m => m.closest('[id]')?.id)
        expect(new Set(ids).size).toBe(ids.length)
        expect(ids).not.toContain('action-menu-portal')
    })

    it('keeps the second open menu open when pressing inside it', async () => {
        render(<>
            <ActionMenu items={[{ label: 'Item A', onClick: vi.fn() }]} entityLabel="A" />
            <ActionMenu items={[{ label: 'Item B', onClick: vi.fn() }]} entityLabel="B" />
        </>)
        fireEvent.click(screen.getByRole('button', { name: 'More actions for A' }))
        fireEvent.click(await screen.findByRole('button', { name: 'More actions for B' }))
        fireEvent.mouseDown(await screen.findByText('Item B'))
        await waitFor(() => expect(screen.queryByText('Item A')).toBeNull())
        expect(screen.getByText('Item B')).toBeTruthy()
    })

    it('draws a divider as a separator, never as a button the arrow keys can land on', async () => {
        render(<ActionMenu entityLabel="A" items={[
            { label: 'First', onClick: vi.fn() },
            { isDivider: true },
            { label: 'Last', onClick: vi.fn() },
        ]} />)
        fireEvent.click(screen.getByRole('button', { name: 'More actions for A' }))
        const first = await screen.findByRole('button', { name: 'First' })
        const last = await screen.findByRole('button', { name: 'Last' })
        expect(await screen.findAllByRole('separator')).toHaveLength(1)
        first.focus()
        fireEvent.keyDown(first, { key: 'ArrowDown' })
        expect(document.activeElement).toBe(last)
    })

    it('gives focus back to the trigger before running an item, so a dialog can return it there', async () => {
        const focusedWhenRun: (Element | null)[] = []
        render(<ActionMenu entityLabel="A" items={[
            { label: 'Reset', onClick: () => focusedWhenRun.push(document.activeElement) },
        ]} />)
        const trigger = screen.getByRole('button', { name: 'More actions for A' })
        fireEvent.click(trigger)
        const item = await screen.findByRole('button', { name: 'Reset' })
        item.focus()
        fireEvent.click(item)
        expect(focusedWhenRun).toEqual([trigger])
    })

    it('renders and toggle menu', async () => {
        render(<ActionMenu onDelete={vi.fn()} />)
        
        const button = screen.getByRole('button')
        expect(button).toBeTruthy()
        
        // Menu should be closed initially
        expect(screen.queryByText(/Delete Project/i)).toBeNull()
        
        // Open menu
        fireEvent.click(button)
        expect(await screen.findByText(/Delete Project/i)).toBeTruthy()
        
        // Close menu
        fireEvent.click(button)
        await waitFor(() => {
            expect(screen.queryByText(/Delete Project/i)).toBeNull()
        })
    })

    it('works with the new items prop', async () => {
        const mockFn1 = vi.fn()
        const mockFn2 = vi.fn()
        
        const items = [
            { label: 'Edit Project', icon: Settings, onClick: mockFn1 },
            { label: 'Remove', icon: Trash2, onClick: mockFn2, isDestructive: true }
        ]
        
        render(<ActionMenu items={items} />)
        
        fireEvent.click(screen.getByRole('button'))
        
        expect(await screen.findByText('Edit Project')).toBeTruthy()
        const removeBtn = screen.getByText('Remove')
        expect(removeBtn).toBeTruthy()
        
        // Clicks item and calls the function
        fireEvent.click(removeBtn)
        expect(mockFn2).toHaveBeenCalled()
    })

    it('maintains backward compatibility with onDelete', async () => {
        const onDelete = vi.fn()
        render(<ActionMenu onDelete={onDelete} />)
        
        fireEvent.click(screen.getByRole('button'))
        const deleteBtn = await screen.findByText(/Delete Project/i)
        
        fireEvent.click(deleteBtn)
        expect(onDelete).toHaveBeenCalled()
    })
})

describe('ActionMenu keyboard', () => {
    it('says whether it is open and which element it controls', async () => {
        render(<ActionMenu items={[{ label: 'Item A', onClick: vi.fn() }]} entityLabel="Engines" />)
        const trigger = screen.getByRole('button', { name: 'More actions for Engines' })
        expect(trigger).toHaveAttribute('aria-expanded', 'false')
        fireEvent.click(trigger)
        const item = await screen.findByRole('button', { name: 'Item A' })
        expect(trigger).toHaveAttribute('aria-expanded', 'true')
        expect(item.closest(`#${CSS.escape(trigger.getAttribute('aria-controls') ?? '')}`)).not.toBeNull()
    })

    it('moves focus to the first enabled item on open and back to the trigger on Escape', async () => {
        render(<ActionMenu items={[
            { label: 'Off', onClick: vi.fn(), disabled: true },
            { label: 'First', onClick: vi.fn() },
            { label: 'Second', onClick: vi.fn() },
        ]} entityLabel="Engines" />)
        const trigger = screen.getByRole('button', { name: 'More actions for Engines' })
        fireEvent.click(trigger)
        await waitFor(() => expect(screen.getByRole('button', { name: 'First' })).toHaveFocus())

        fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowDown' })
        await waitFor(() => expect(screen.getByRole('button', { name: 'Second' })).toHaveFocus())
        fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowDown' })
        await waitFor(() => expect(screen.getByRole('button', { name: 'First' })).toHaveFocus())

        fireEvent.keyDown(document, { key: 'Escape' })
        await waitFor(() => expect(screen.queryByRole('button', { name: 'First' })).toBeNull())
        expect(trigger).toHaveFocus()
    })
})
