import React, { useState, useEffect, useRef } from 'react';
import { Pipette, Check, X } from 'lucide-react';
import { COLORS_64 } from './colorPalette';

interface ColorSwatchPickerProps {
    value: string;
    onChange: (color: string) => void;
    size?: 'sm' | 'md';
    /** 'dot' draws the trigger as a small round color dot (inset lists). */
    shape?: 'square' | 'dot';
    /** Accessible name for the trigger. */
    label?: string;
    tabIndex?: number;
}

export const ColorSwatchPicker: React.FC<ColorSwatchPickerProps> = ({ value, onChange, size = 'md', shape = 'square', label = 'Change color', tabIndex }) => {
    const [isOpen, setIsOpen] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };

        const handleEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setIsOpen(false);
        };

        if (isOpen) {
            document.addEventListener('mousedown', handleClickOutside);
            document.addEventListener('keydown', handleEscape);
        }
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleEscape);
        };
    }, [isOpen]);

    const swatchSize = size === 'sm' ? '18px' : '24px';

    return (
        <div ref={containerRef} className="color-swatch-picker">
            {/* Active Color Trigger */}
            {shape === 'dot' ? (
            <button
                type="button"
                className="color-swatch-picker__dot"
                tabIndex={tabIndex}
                onClick={(e) => {
                    e.stopPropagation();
                    setIsOpen(!isOpen);
                }}
                style={{ background: value || 'var(--action-primary)' }}
                title={label}
                aria-label={label}
                aria-expanded={isOpen}
            />
            ) : (
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    setIsOpen(!isOpen);
                }}
                style={{
                    width: swatchSize,
                    height: swatchSize,
                    borderRadius: '4px',
                    background: value || 'var(--action-primary)',
                    border: '1px solid var(--border)',
                    padding: 0,
                    cursor: 'pointer',
                    boxShadow: 'var(--shadow-sm)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                }}
                title="Change Color"
            >
                <div style={{ width: '4px', height: '4px', borderRadius: '50%', background: 'var(--surface-glass-half)' }} />
            </button>
            )}

            {/* Popover */}
            {isOpen && (
                <div 
                    className="popover-panel"
                    style={{
                        position: 'absolute',
                        top: 'calc(100% + 8px)',
                        left: 0,
                        width: 'max-content',
                        minWidth: '220px'
                    }}
                >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <span style={{ fontSize: 'var(--type-micro)', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Palette</span>
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                                <Pipette size={14} style={{ color: 'var(--text-muted)', cursor: 'pointer' }} />
                                <input
                                    type="color"
                                    value={value}
                                    onChange={(e) => onChange(e.target.value)}
                                    style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }}
                                />
                            </div>
                            <X size={14} style={{ color: 'var(--text-muted)', cursor: 'pointer' }} onClick={() => setIsOpen(false)} />
                        </div>
                    </div>

                    <div style={{ 
                        display: 'grid', 
                        gridTemplateColumns: 'repeat(8, 1fr)', 
                        gap: '4px',
                        maxHeight: '220px',
                        overflowY: 'auto',
                        padding: '2px'
                    }}>
                        {COLORS_64.map(color => (
                            <button
                                key={color}
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onChange(color);
                                    setIsOpen(false);
                                }}
                                style={{
                                    width: '20px',
                                    height: '20px',
                                    borderRadius: '3px',
                                    background: color,
                                    border: value === color ? '2px solid var(--action-primary)' : '1px solid var(--border)',
                                    padding: 0,
                                    cursor: 'pointer',
                                    transition: 'all 0.1s'
                                }}
                                title={color}
                            >
                                {value === color && <Check size={10} color="white" />}
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
};
