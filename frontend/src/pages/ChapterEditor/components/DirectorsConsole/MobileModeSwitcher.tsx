import type { LucideIcon } from 'lucide-react';

interface MobileModeSwitcherProps {
  tools: Array<{ id: string; label: string; icon: LucideIcon }>;
  activeToolId: string;
  onSelect: (id: string) => void;
}

/**
 * The phone's bottom mode bar (M3): Cast, Listen, Revise and Write, icon over
 * label like an iOS tab bar. Presentational only; DirectorsConsole owns the
 * active mode and reports selections. A persistent bar, not a modal, so no
 * focus trap. Uses `role="tablist"`/`role="tab"` like the desktop switch.
 */
export function MobileModeSwitcher({ tools, activeToolId, onSelect }: MobileModeSwitcherProps) {
  return (
    <div className="mobile-mode-switcher" role="tablist" aria-label="Chapter editor modes">
      {tools.map((tool) => {
        const Icon = tool.icon;
        const isActive = tool.id === activeToolId;

        return (
          <button
            key={tool.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-current={isActive ? 'true' : undefined}
            aria-label={tool.label}
            className={`mobile-mode-switcher__item${isActive ? ' mobile-mode-switcher__item--active' : ''}`}
            onClick={() => onSelect(tool.id)}
          >
            <Icon aria-hidden="true" size={18} strokeWidth={isActive ? 2.4 : 2} />
            <span className="mobile-mode-switcher__label">{tool.label}</span>
          </button>
        );
      })}
    </div>
  );
}
