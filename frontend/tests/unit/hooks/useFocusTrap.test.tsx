import { render, screen, fireEvent } from '@testing-library/react'
import { useRef, useState } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { useFocusTrap } from '@/hooks/useFocusTrap'

// A simple test harness that renders a dialog-like container with two buttons
function FocusTrapHarness({ isOpen }: { isOpen: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useFocusTrap(ref, isOpen)
  return (
    <div>
      <button data-testid="trigger">Trigger outside</button>
      {isOpen && (
        <div ref={ref} data-testid="trap">
          <button data-testid="first">First</button>
          <button data-testid="second">Second</button>
        </div>
      )}
    </div>
  )
}

function ToggleHarness() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useFocusTrap(ref, open)
  return (
    <div>
      <button data-testid="opener" onClick={() => setOpen(true)}>Open</button>
      {open && (
        <div ref={ref} data-testid="trap">
          <button data-testid="close" onClick={() => setOpen(false)}>Close</button>
        </div>
      )}
    </div>
  )
}

describe('useFocusTrap', () => {
  it('focuses the first focusable element when isOpen becomes true', () => {
    const { container } = render(<FocusTrapHarness isOpen={true} />)
    const first = container.querySelector('[data-testid="first"]') as HTMLElement
    expect(document.activeElement).toBe(first)
  })

  it('wraps Tab from last element back to first', () => {
    const { container } = render(<FocusTrapHarness isOpen={true} />)
    const second = container.querySelector('[data-testid="second"]') as HTMLElement
    second.focus()
    expect(document.activeElement).toBe(second)

    fireEvent.keyDown(document, { key: 'Tab', bubbles: true })
    expect(document.activeElement).toBe(
      container.querySelector('[data-testid="first"]')
    )
  })

  it('wraps Shift+Tab from first element back to last', () => {
    const { container } = render(<FocusTrapHarness isOpen={true} />)
    const first = container.querySelector('[data-testid="first"]') as HTMLElement
    first.focus()
    expect(document.activeElement).toBe(first)

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true, bubbles: true })
    expect(document.activeElement).toBe(
      container.querySelector('[data-testid="second"]')
    )
  })

  it('restores focus to the element that was focused before opening', () => {
    const { container, rerender } = render(<ToggleHarness />)
    const opener = container.querySelector('[data-testid="opener"]') as HTMLElement
    opener.focus()
    expect(document.activeElement).toBe(opener)

    // Open
    fireEvent.click(opener)
    // The trap is now open; activeElement should have shifted to "close"
    expect(document.activeElement).toBe(
      container.querySelector('[data-testid="close"]')
    )

    // Close — focus should return to the opener
    fireEvent.click(container.querySelector('[data-testid="close"]') as HTMLElement)
    // After close, rerender with isOpen=false happens via state
    expect(document.activeElement).toBe(opener)
  })

  it('calls onEscape on Escape and not on other keys', () => {
    const onEscape = vi.fn()
    function Harness() {
      const ref = useRef<HTMLDivElement>(null)
      useFocusTrap(ref, true, onEscape)
      return <div ref={ref}><button>Only</button></div>
    }
    render(<Harness />)
    fireEvent.keyDown(document, { key: 'Enter' })
    expect(onEscape).not.toHaveBeenCalled()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onEscape).toHaveBeenCalledTimes(1)
  })

  it('leaves Escape alone when no onEscape is given', () => {
    render(<FocusTrapHarness isOpen={true} />)
    const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    document.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(false)
  })

  it('returns focus to the opener even when the dialog has an autoFocus child', () => {
    function AutoFocusHarness() {
      const [open, setOpen] = useState(false)
      const ref = useRef<HTMLDivElement>(null)
      useFocusTrap(ref, open, () => setOpen(false))
      return (
        <div>
          <button data-testid="opener" onClick={() => setOpen(true)}>Open</button>
          {open && (
            <div ref={ref}>
              <input data-testid="field" autoFocus />
            </div>
          )}
        </div>
      )
    }
    const { container } = render(<AutoFocusHarness />)
    const opener = container.querySelector('[data-testid="opener"]') as HTMLElement
    opener.focus()
    fireEvent.click(opener)
    expect(document.activeElement).toBe(container.querySelector('[data-testid="field"]'))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(container.querySelector('[data-testid="field"]')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('returns focus to the opener when the dialog unmounts while open', () => {
    function Child({ onDone }: { onDone: () => void }) {
      const ref = useRef<HTMLDivElement>(null)
      useFocusTrap(ref, true)
      return <div ref={ref}><button data-testid="inner" onClick={onDone}>Done</button></div>
    }
    function Parent() {
      const [open, setOpen] = useState(false)
      return (
        <div>
          <button data-testid="opener" onClick={() => setOpen(true)}>Open</button>
          {open && <Child onDone={() => setOpen(false)} />}
        </div>
      )
    }
    const { container } = render(<Parent />)
    const opener = container.querySelector('[data-testid="opener"]') as HTMLElement
    opener.focus()
    fireEvent.click(opener)
    expect(document.activeElement).toBe(container.querySelector('[data-testid="inner"]'))
    fireEvent.click(container.querySelector('[data-testid="inner"]') as HTMLElement)
    expect(document.activeElement).toBe(opener)
  })

  it('holds focus on the container when nothing inside is focusable', () => {
    function Lightbox() {
      const ref = useRef<HTMLDivElement>(null)
      useFocusTrap(ref, true)
      return <div ref={ref} tabIndex={-1} data-testid="box"><img alt="" /></div>
    }
    const { container } = render(<Lightbox />)
    expect(document.activeElement).toBe(container.querySelector('[data-testid="box"]'))
    const ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    document.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
  })
})

describe('useFocusTrap with stacked dialogs and edge keys', () => {
  function Dialog({ id, onEscape, children }: { id: string; onEscape?: () => void; children?: React.ReactNode }) {
    const ref = useRef<HTMLDivElement>(null)
    useFocusTrap(ref, true, onEscape)
    return (
      <div ref={ref} data-testid={id}>
        <button data-testid={`${id}-a`}>a</button>
        {children}
        <button data-testid={`${id}-z`}>z</button>
      </div>
    )
  }

  it('Escape closes only the top dialog when a dialog opens another', () => {
    const outerEscape = vi.fn()
    function Page() {
      const [inner, setInner] = useState(true)
      return (
        <Dialog id="outer" onEscape={outerEscape}>
          {inner && <Dialog id="inner" onEscape={() => setInner(false)} />}
        </Dialog>
      )
    }
    const { container } = render(<Page />)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(container.querySelector('[data-testid="inner"]')).toBeNull()
    expect(outerEscape).not.toHaveBeenCalled()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(outerEscape).toHaveBeenCalledTimes(1)
  })

  it('Tab stays inside the top dialog when it opens inside another', () => {
    // The inner dialog is the outer one's trailing focusable region, so both traps
    // see the same last element.
    function Page() {
      const [inner, setInner] = useState(false)
      const ref = useRef<HTMLDivElement>(null)
      useFocusTrap(ref, true)
      return (
        <div ref={ref}>
          <button data-testid="open-inner" onClick={() => setInner(true)}>open</button>
          {inner && <Dialog id="inner" />}
        </div>
      )
    }
    const { container } = render(<Page />)
    fireEvent.click(container.querySelector('[data-testid="open-inner"]') as HTMLElement)
    const innerZ = container.querySelector('[data-testid="inner-z"]') as HTMLElement
    innerZ.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(document.activeElement).toBe(container.querySelector('[data-testid="inner-a"]'))
  })

  it('ignores Escape while an IME composition is active', () => {
    const onEscape = vi.fn()
    render(<Dialog id="d" onEscape={onEscape} />)
    fireEvent.keyDown(document, { key: 'Escape', isComposing: true })
    expect(onEscape).not.toHaveBeenCalled()
  })

  it('does not send focus back to a field the user left before opening', () => {
    // Safari does not focus a clicked button: the field blurs to <body> and no
    // focusin marks the opener, so the field must not be treated as the opener.
    function Page() {
      const [open, setOpen] = useState(false)
      const ref = useRef<HTMLDivElement>(null)
      useFocusTrap(ref, open, () => setOpen(false))
      return (
        <div>
          <input data-testid="search" />
          <button data-testid="opener" onClick={() => setOpen(true)}>Open</button>
          {open && <div ref={ref} data-testid="d"><button>a</button></div>}
        </div>
      )
    }
    const { container } = render(<Page />)
    const search = container.querySelector('[data-testid="search"]') as HTMLElement
    search.focus()
    search.blur()
    fireEvent.click(container.querySelector('[data-testid="opener"]') as HTMLElement)
    expect(container.querySelector('[data-testid="d"]')!.contains(document.activeElement)).toBe(true)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.activeElement).not.toBe(search)
  })
})
