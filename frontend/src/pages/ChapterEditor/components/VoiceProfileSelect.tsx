import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import type { VoiceOption } from '@/utils/voiceProfiles';
import { VoicePreviewButton } from '@/components/VoicePreviewButton';

interface VoiceProfileSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: VoiceOption[];
  defaultLabel?: string;
  className?: string;
  style?: React.CSSProperties;
  title?: string;
  disabled?: boolean;
}

type Row =
  | { kind: 'heading'; key: string; label: string }
  | { kind: 'option'; key: string; option: VoiceOption | null; label: string; value: string };

/**
 * The one voice picker: a trigger that opens a searchable list with this
 * book's cast first and a play button on every voice that has a sample.
 * Disabled voices stay visible with their reason but cannot be chosen.
 */
export const VoiceProfileSelect: React.FC<VoiceProfileSelectProps> = ({
  value,
  onChange,
  options,
  defaultLabel = 'Use Project Default',
  className,
  style,
  title,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const choices = useMemo(() => options.filter((opt) => opt.id !== 'separator-line'), [options]);
  const selected = choices.find((opt) => opt.value === value) ?? null;
  const triggerLabel = value ? (selected?.name ?? value) : defaultLabel;

  const rows = useMemo<Row[]>(() => {
    const needle = query.trim().toLowerCase();
    const matches = (opt: VoiceOption) =>
      !needle || `${opt.name} ${opt.value} ${opt.character_name ?? ''}`.toLowerCase().includes(needle);
    const out: Row[] = [];
    if (!needle || defaultLabel.toLowerCase().includes(needle)) {
      out.push({ kind: 'option', key: 'default', option: null, label: defaultLabel, value: '' });
    }
    const cast = choices.filter((opt) => opt.character_name && matches(opt));
    const rest = choices.filter((opt) => !opt.character_name && matches(opt));
    const add = (heading: string, list: VoiceOption[]) => {
      if (list.length === 0) return;
      out.push({ kind: 'heading', key: `h-${heading}`, label: heading });
      list.forEach((opt, idx) => out.push({ kind: 'option', key: `${opt.id}-${idx}`, option: opt, label: opt.name, value: opt.value }));
    };
    add("This book's cast", cast);
    add(cast.length > 0 ? 'Other voices' : 'Voices', rest);
    return out;
  }, [choices, defaultLabel, query]);

  const optionRows = rows.filter((row): row is Extract<Row, { kind: 'option' }> => row.kind === 'option');
  const isChoosable = (row: Extract<Row, { kind: 'option' }>) => !row.option?.disabled;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    setQuery('');
    setHighlight(0);
  };

  const choose = (row: Extract<Row, { kind: 'option' }>) => {
    if (!isChoosable(row)) return;
    onChange(row.value);
    close();
  };

  const onSearchKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlight((current) => Math.min(current + 1, optionRows.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlight((current) => Math.max(current - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const row = optionRows[highlight];
      if (row) choose(row);
    }
  };

  return (
    <div
      ref={rootRef}
      className={className}
      style={{ position: 'relative', ...style }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        disabled={disabled}
        title={title}
        onClick={() => (open ? close() : setOpen(true))}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.5rem',
          width: '100%',
          padding: '0.4rem 0.6rem 0.4rem 0.8rem',
          borderRadius: '8px',
          border: '1px solid var(--border)',
          background: 'var(--surface-light)',
          color: 'var(--text-primary)',
          fontSize: '0.85rem',
          textAlign: 'left',
          cursor: disabled ? 'not-allowed' : 'pointer',
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{triggerLabel}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div
          style={{
            position: 'absolute',
            zIndex: 50,
            top: 'calc(100% + 4px)',
            left: 0,
            minWidth: '100%',
            width: 'max(100%, 280px)',
            maxHeight: 320,
            display: 'flex',
            flexDirection: 'column',
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 12,
            boxShadow: 'var(--shadow-lg)',
            overflow: 'hidden',
          }}
        >
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0.5rem 0.75rem', borderBottom: '1px solid var(--border)' }}>
            <Search size={14} aria-hidden="true" />
            <input
              autoFocus
              type="search"
              aria-label="Search voices"
              placeholder="Search voices"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setHighlight(0);
              }}
              onKeyDown={onSearchKeyDown}
              style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: 'var(--text-primary)', fontSize: '0.85rem' }}
            />
          </label>
          <ul id={listId} role="listbox" aria-label="Voices" style={{ listStyle: 'none', margin: 0, padding: '0.25rem 0', overflowY: 'auto' }}>
            {rows.map((row) => {
              if (row.kind === 'heading') {
                return (
                  <li key={row.key} role="presentation" style={{ padding: '0.4rem 0.75rem 0.2rem', fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                    {row.label}
                  </li>
                );
              }
              const index = optionRows.indexOf(row);
              const isDisabled = !isChoosable(row);
              return (
                <li
                  key={row.key}
                  role="presentation"
                  style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 0.5rem 0 0', background: index === highlight ? 'var(--accent-tint-bg)' : 'transparent' }}
                  onMouseEnter={() => setHighlight(index)}
                >
                  <div
                    role="option"
                    aria-selected={row.value === value}
                    aria-disabled={isDisabled || undefined}
                    title={row.option?.disabled_reason || undefined}
                    onClick={() => choose(row)}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      padding: '0.45rem 0.75rem',
                      fontSize: '0.85rem',
                      color: isDisabled ? 'var(--text-muted)' : 'var(--text-primary)',
                      cursor: isDisabled ? 'not-allowed' : 'pointer',
                      fontWeight: row.value === value ? 600 : 400,
                    }}
                  >
                    {row.label}
                  </div>
                  {row.option && <VoicePreviewButton url={row.option.preview_url} name={row.option.name} />}
                </li>
              );
            })}
            {optionRows.length === 0 && (
              <li role="presentation" style={{ padding: '0.75rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                No voices match.
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
};
