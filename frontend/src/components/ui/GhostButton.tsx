import React, { useState } from 'react';
import type { LucideIcon } from 'lucide-react';

interface GhostButtonProps {
    onClick: (e: React.MouseEvent) => void;
    icon: LucideIcon;
    label?: string;
    ariaLabel?: string;
    className?: string;
    style?: React.CSSProperties;
    iconSize?: number;
    title?: string;
    isActive?: boolean;
    disabled?: boolean;
    iconClassName?: string;
}

export const GhostButton: React.FC<GhostButtonProps> = ({
    onClick,
    icon: Icon,
    label,
    ariaLabel,
    className = "",
    style = {},
    iconSize = 18,
    title,
    isActive = false,
    disabled = false,
    iconClassName = ""
}) => {
    // Hover state is tracked in JS because the inline `style` prop below sets
    // border/color/background explicitly, and inline styles win over the
    // `.btn-ghost:hover` stylesheet rule (pseudo-class rules cannot override an
    // inline style without !important). Removing this makes hover a no-op.
    const [isHovered, setIsHovered] = useState(false);

    const baseStyle: React.CSSProperties = {
        gap: label ? '8px' : '0',
        padding: label ? '0 20px' : '0',
        height: '40px',
        width: label ? 'auto' : '40px',
        minWidth: '40px',
        borderRadius: 'var(--radius-button)',
        border: (isActive || isHovered) ? '1px solid var(--action-primary)' : '1px solid var(--border)',
        color: (isActive || isHovered) ? 'var(--action-primary)' : 'var(--text-secondary)',
        background: (isActive || isHovered) ? 'var(--accent-glow)' : 'transparent',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
        fontWeight: 700,
        fontSize: 'var(--type-callout)',
        boxShadow: isActive ? 'var(--shadow-sm)' : 'none',
        ...style
    };

    return (
        <button
            onClick={onClick}
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            className={`btn-ghost btn-responsive ${className}`}
            style={baseStyle}
            title={title}
            aria-label={ariaLabel || title || label}
            disabled={disabled}
        >
            <Icon size={iconSize} strokeWidth={isActive ? 2.5 : 2} className={iconClassName} style={{ flexShrink: 0 }} />
            {label && <span className="nav-label">{label}</span>}
        </button>
    );
};
