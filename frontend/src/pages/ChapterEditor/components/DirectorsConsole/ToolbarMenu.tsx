import React, { useEffect, useId, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type ToolbarMenuEntry =
  | { kind: 'item'; id: string; label: string; icon?: LucideIcon; onSelect: () => void; disabled?: boolean; shortcut?: string }
  | { kind: 'check'; id: string; label: string; checked: boolean; onSelect: () => void; disabled?: boolean; role?: 'menuitemcheckbox' | 'menuitemradio' }
  | { kind: 'separator'; id: string }
  | { kind: 'heading'; id: string; label: string };

interface ToolbarMenuProps {
  label: string;
  trigger: React.ReactNode;
  entries: ToolbarMenuEntry[];
  triggerClassName?: string;
  testId?: string;
  align?: 'start' | 'end';
}

/**
 * A small pull-down menu for the workspace toolbar: one trigger button, one
 * role="menu" list. Closes on choose, Escape, or a click outside. Arrow keys
 * move between items; focus returns to the trigger on close.
 */
export const ToolbarMenu: React.FC<ToolbarMenuProps> = ({ label, trigger, entries, triggerClassName, testId, align = 'end' }) => {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const handlePointer = (event: MouseEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handlePointer);
    const first = menuRef.current?.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])');
    first?.focus();
    return () => document.removeEventListener('mousedown', handlePointer);
  }, [open]);

  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? []);
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(index + 1) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(index - 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'Tab') {
      close(false);
    }
  };

  const choose = (entry: Extract<ToolbarMenuEntry, { onSelect: () => void }>) => {
    if (entry.disabled) return;
    close(true);
    entry.onSelect();
  };

  return (
    <div className="workspace-menu" ref={wrapperRef}>
      <button
        ref={triggerRef}
        type="button"
        className={triggerClassName ?? 'workspace-toolbar__icon-btn'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        title={label}
        data-testid={testId}
        onClick={() => setOpen((value) => !value)}
      >
        {trigger}
      </button>
      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={label}
          className={`workspace-menu__list workspace-menu__list--${align}`}
          onKeyDown={handleMenuKeyDown}
        >
          {entries.map((entry) => {
            if (entry.kind === 'separator') {
              return <div key={entry.id} role="separator" className="workspace-menu__separator" />;
            }
            if (entry.kind === 'heading') {
              return (
                <div key={entry.id} role="presentation" className="workspace-menu__heading">
                  {entry.label}
                </div>
              );
            }
            if (entry.kind === 'check') {
              return (
                <div
                  key={entry.id}
                  role={entry.role ?? 'menuitemcheckbox'}
                  aria-checked={entry.checked}
                  aria-disabled={entry.disabled || undefined}
                  tabIndex={-1}
                  className="workspace-menu__item"
                  onClick={() => choose(entry)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      choose(entry);
                    }
                  }}
                >
                  <span className="workspace-menu__check" aria-hidden="true">
                    {entry.checked && <Check size={14} />}
                  </span>
                  <span className="workspace-menu__label">{entry.label}</span>
                </div>
              );
            }
            const Icon = entry.icon;
            return (
              <div
                key={entry.id}
                role="menuitem"
                aria-disabled={entry.disabled || undefined}
                tabIndex={-1}
                className="workspace-menu__item"
                onClick={() => choose(entry)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    choose(entry);
                  }
                }}
              >
                <span className="workspace-menu__check" aria-hidden="true">
                  {Icon && <Icon size={14} />}
                </span>
                <span className="workspace-menu__label">{entry.label}</span>
                {entry.shortcut && <kbd className="workspace-menu__shortcut">{entry.shortcut}</kbd>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
