import { render, screen, fireEvent } from '@testing-library/react'
import { Switch } from '@/components/ui/Switch'
import { describe, it, expect, vi } from 'vitest'

describe('Switch', () => {
  it.each([false, true])('renders with role="switch" and aria-checked=%s', (checked) => {
    render(<Switch checked={checked} onChange={vi.fn()} label="Dark mode" />)
    const btn = screen.getByRole('switch', { name: 'Dark mode' })
    expect(btn.getAttribute('aria-checked')).toBe(String(checked))
  })

  it.each([false, true])('calls onChange with the toggled value when checked=%s', (checked) => {
    const onChange = vi.fn()
    render(<Switch checked={checked} onChange={onChange} label="Feature" />)
    fireEvent.click(screen.getByRole('switch'))
    expect(onChange).toHaveBeenCalledWith(!checked)
  })

  it('does not call onChange when disabled', () => {
    const onChange = vi.fn()
    render(<Switch checked={false} onChange={onChange} label="Feature" disabled />)
    fireEvent.click(screen.getByRole('switch'))
    expect(onChange).not.toHaveBeenCalled()
  })
})
