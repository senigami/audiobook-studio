import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { api } from '@/api';
import type { VoiceMetadata } from '@/types';
import type { VoiceOption } from '@/utils/voiceProfiles';
import { VoicePreviewButton } from '@/components/VoicePreviewButton';
import { FirstStartSpinner } from '@/components/FirstStartNote';
import '@/pages/ChapterEditor/components/VoiceProfileSelect.css';
import { getSnapshot, pause } from '@/store/playerBus';

interface VoiceProfileSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: VoiceOption[];
  defaultLabel?: string;
  className?: string;
  style?: React.CSSProperties;
  title?: string;
  /** Names the field, for a picker whose label is only text beside it. The chosen voice is read after it. */
  ariaLabel?: string;
  disabled?: boolean;
  /** The voice the default row stands for, so that row can say why it can't be used. */
  inheritedValue?: string;
  /** Voices (option values) heard in the current chapter: listed first under "In this chapter". */
  chapterVoices?: ReadonlySet<string>;
  /**
   * Draws the trigger as a whole list row instead of the compact field: the
   * content replaces the label and chevron, and the label names the row.
   */
  rowTrigger?: { content: React.ReactNode; ariaLabel: string; className?: string };
}

/** Library rows shown before "Show all voices". */
const LIBRARY_PREVIEW_COUNT = 20;

const FILTER_FIELDS = [
  { key: 'gender', label: 'Gender' },
  { key: 'age', label: 'Age' },
  { key: 'style', label: 'Style' },
  { key: 'accent', label: 'Accent' },
] as const;
type FilterKey = (typeof FILTER_FIELDS)[number]['key'];

function attributeValues(meta: VoiceMetadata | undefined, key: FilterKey): string[] {
  const raw = meta?.attributes?.[key];
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}

// A profile belongs to the voice whose name it starts with ("Aria - Warm" is Aria).
function metaFor(metadata: VoiceMetadata[], opt: VoiceOption): VoiceMetadata | undefined {
  const base = opt.value.split(' - ')[0].trim().toLowerCase();
  return metadata.find((m) => m.name.toLowerCase() === base || m.id.toLowerCase() === base);
}

// Voice metadata is the same for every picker on the page: load it once.
let metadataCache: Promise<VoiceMetadata[]> | null = null;
function loadVoiceMetadata(): Promise<VoiceMetadata[]> {
  if (!metadataCache) {
    try {
      metadataCache = Promise.resolve(api.listVoicesWithMetadata()).then((list) => (Array.isArray(list) ? list : []));
    } catch {
      metadataCache = Promise.resolve([]);
    }
    metadataCache = metadataCache.catch(() => {
      metadataCache = null;
      return [];
    });
  }
  return metadataCache;
}
/** Test hook: forget the loaded metadata. */
export function resetVoiceMetadataCacheForTests() {
  metadataCache = null;
}

type Row =
  | { kind: 'heading'; key: string; label: string }
  | { kind: 'option'; key: string; option: VoiceOption | null; label: string; subtitle: string; value: string }
  | { kind: 'show-all'; key: string; total: number };

function describeVoice(meta: VoiceMetadata | undefined): string {
  if (!meta) return '';
  return (['gender', 'age', 'style', 'accent'] as const)
    .map((key) => attributeValues(meta, key)[0])
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * The one voice picker: a trigger that opens a searchable list grouped as
 * In this chapter, In this book (voices the cast already uses) and Library,
 * with a play button on every voice that has a sample. The library shows its
 * first rows, then "Show all voices"; searching or filtering shows every
 * match. Disabled voices stay visible with their reason but cannot be chosen.
 */
export const VoiceProfileSelect: React.FC<VoiceProfileSelectProps> = ({
  value,
  onChange,
  options,
  defaultLabel = 'Use Project Default',
  className,
  style,
  title,
  ariaLabel,
  disabled = false,
  chapterVoices,
  rowTrigger,
  inheritedValue,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const [metadata, setMetadata] = useState<VoiceMetadata[]>([]);
  const [filters, setFilters] = useState<Partial<Record<FilterKey, string>>>({});
  const [showAll, setShowAll] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const optionId = (index: number) => `${listId}-option-${index}`;

  const choices = useMemo(() => options.filter((opt) => opt.id !== 'separator-line'), [options]);

  // A sample started from this list stops when the list closes or the picker
  // goes away; a preview started anywhere else is left alone.
  const previewUrls = useMemo(
    () => new Set(choices.map((opt) => opt.preview_url).filter((url): url is string => Boolean(url))),
    [choices],
  );
  const stopOwnPreview = () => {
    const bus = getSnapshot();
    if (bus.scope === 'preview' && bus.playing && bus.audioUrl && previewUrls.has(bus.audioUrl)) pause();
  };
  // One line for the whole list while an engine's first check runs, not a word per voice.
  const waitingOn = choices.find((opt) => opt.waiting_on)?.waiting_on;
  const inheritedLabel = choices.find((opt) => opt.value === inheritedValue)?.disabled_label ?? '';
  const selected = choices.find((opt) => opt.value === value) ?? null;
  const triggerLabel = value ? (selected?.name ?? value) : defaultLabel;

  const rows = useMemo<Row[]>(() => {
    const needle = query.trim().toLowerCase();
    const active = Object.entries(filters) as [FilterKey, string][];
    const matches = (opt: VoiceOption) => {
      if (needle && !`${opt.name} ${opt.value} ${opt.character_name ?? ''}`.toLowerCase().includes(needle)) return false;
      if (active.length === 0) return true;
      const meta = metaFor(metadata, opt);
      return active.every(([key, value]) => attributeValues(meta, key).includes(value));
    };
    const out: Row[] = [];
    if (active.length === 0 && (!needle || defaultLabel.toLowerCase().includes(needle))) {
      out.push({ kind: 'option', key: 'default', option: null, label: defaultLabel, subtitle: inheritedLabel, value: '' });
    }
    const visible = choices.filter(matches);
    const inChapter = visible.filter((opt) => chapterVoices?.has(opt.value));
    const inBook = visible.filter((opt) => !chapterVoices?.has(opt.value) && opt.character_name);
    const library = visible.filter((opt) => !chapterVoices?.has(opt.value) && !opt.character_name);
    // A voice the cast uses is titled by its voice, with who uses it underneath.
    const optionRow = (opt: VoiceOption, idx: number): Row => ({
      kind: 'option',
      key: `${opt.id}-${idx}`,
      option: opt,
      label: opt.character_name ? (opt.profile_name ?? opt.value) : opt.name,
      subtitle: [
        opt.disabled_label,
        opt.character_name ? `Used by ${opt.character_name}` : describeVoice(metaFor(metadata, opt)),
      ].filter(Boolean).join(' · '),
      value: opt.value,
    });
    const add = (heading: string, list: VoiceOption[]) => {
      if (list.length === 0) return;
      out.push({ kind: 'heading', key: `h-${heading}`, label: heading });
      list.forEach((opt, idx) => out.push(optionRow(opt, idx)));
    };
    add('In this chapter', inChapter);
    add('In this book', inBook);
    // Searching or filtering shows every match; otherwise the library is cut
    // short, keeping the chosen voice in view.
    const narrowed = Boolean(needle) || active.length > 0;
    const libraryTotal = choices.filter((opt) => !chapterVoices?.has(opt.value) && !opt.character_name).length;
    const shown = narrowed || showAll || library.length <= LIBRARY_PREVIEW_COUNT
      ? library
      : library.filter((opt, idx) => idx < LIBRARY_PREVIEW_COUNT || opt.value === value);
    add('Library', shown);
    if (shown.length < library.length) out.push({ kind: 'show-all', key: 'show-all', total: libraryTotal });
    return out;
  }, [choices, defaultLabel, inheritedLabel, query, filters, metadata, chapterVoices, showAll, value]);

  const optionRows = rows.filter((row): row is Extract<Row, { kind: 'option' }> => row.kind === 'option');
  const isChoosable = (row: Extract<Row, { kind: 'option' }>) => !row.option?.disabled;

  useEffect(() => {
    if (!open) return;
    let live = true;
    void loadVoiceMetadata().then((list) => { if (live) setMetadata(list); });
    return () => { live = false; };
  }, [open]);

  const chipValues = useMemo(() => {
    const out: Record<FilterKey, string[]> = { gender: [], age: [], style: [], accent: [] };
    for (const m of metadata) {
      for (const { key } of FILTER_FIELDS) {
        for (const v of attributeValues(m, key)) if (!out[key].includes(v)) out[key].push(v);
      }
    }
    return out;
  }, [metadata]);

  const close = ({ restoreFocus = false } = {}) => {
    setOpen(false);
    setQuery('');
    setFilters({});
    setShowAll(false);
    setHighlight(0);
    stopOwnPreview();
    if (restoreFocus) triggerRef.current?.focus();
  };
  // Latest values for the document listener and the unmount cleanup.
  const latestRef = useRef({ open, close, stopOwnPreview });
  useEffect(() => {
    latestRef.current = { open, close, stopOwnPreview };
  });

  // Capture phase: this picker (and its play buttons) stop pointerdown from
  // bubbling, so a bubbling listener would miss a press inside a second picker.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) latestRef.current.close();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open]);

  // Unmounting while open (leaving the page, a row removed) also stops the sample.
  useEffect(() => () => {
    const latest = latestRef.current;
    if (latest.open) latest.stopOwnPreview();
  }, []);

  const toggleFilter = (key: FilterKey, value: string) => {
    setFilters((current) => {
      const next = { ...current };
      if (next[key] === value) delete next[key];
      else next[key] = value;
      return next;
    });
    setHighlight(0);
  };

  const choose = (row: Extract<Row, { kind: 'option' }>) => {
    if (!isChoosable(row)) return;
    onChange(row.value);
    close({ restoreFocus: true });
  };

  const onSearchKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close({ restoreFocus: true });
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
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        disabled={disabled}
        title={title}
        aria-label={rowTrigger?.ariaLabel ?? (ariaLabel && `${ariaLabel}: ${triggerLabel}`)}
        className={rowTrigger?.className}
        onClick={() => (open ? close() : setOpen(true))}
        style={rowTrigger ? undefined : {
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
          fontSize: 'var(--type-callout)',
          textAlign: 'left',
          cursor: disabled ? 'not-allowed' : 'pointer',
        }}
      >
        {rowTrigger ? rowTrigger.content : (
          <>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{triggerLabel}</span>
            <ChevronDown size={14} aria-hidden="true" />
          </>
        )}
      </button>
      {open && (
        <div
          style={{
            position: 'absolute',
            zIndex: 'var(--z-popover-inline)',
            top: 'calc(100% + 4px)',
            ...(rowTrigger
              ? { right: 0, width: 'min(360px, 100%)' }
              : { left: 0, minWidth: '100%', width: 'max(100%, 280px)' }),
            maxHeight: 360,
            display: 'flex',
            flexDirection: 'column',
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 12,
            boxShadow: 'var(--shadow-lg)',
            overflow: 'hidden',
          }}
        >
          <label className="voice-picker__search">
            <Search size={14} aria-hidden="true" />
            <input
              ref={searchRef}
              autoFocus
              type="search"
              aria-label="Search voices"
              aria-controls={listId}
              aria-activedescendant={optionRows[highlight] ? optionId(highlight) : undefined}
              placeholder="Search voices"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setHighlight(0);
              }}
              onKeyDown={onSearchKeyDown}
              className="voice-picker__search-input"
            />
          </label>
          {waitingOn && (
            <p className="voice-picker__waiting" role="status">
              <FirstStartSpinner size={14} />
              {waitingOn} is getting ready. Voices turn on by themselves.
            </p>
          )}
          {FILTER_FIELDS.some(({ key }) => chipValues[key].length > 0) && (
            <div role="group" aria-label="Filter voices" style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '0.4rem 0.75rem', borderBottom: '1px solid var(--border)' }}>
              {FILTER_FIELDS.filter(({ key }) => chipValues[key].length > 0).map(({ key, label }) => (
                <div key={key} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4 }}>
                  <span style={{ fontSize: 'var(--type-micro)', color: 'var(--text-muted)', width: 48 }}>{label}</span>
                  {chipValues[key].map((value) => {
                    const on = filters[key] === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleFilter(key, value)}
                        style={{
                          fontSize: 'var(--type-caption)',
                          padding: '2px 8px',
                          borderRadius: 999,
                          border: '1px solid var(--border)',
                          background: on ? 'var(--accent-tint-bg)' : 'transparent',
                          color: on ? 'var(--action-primary)' : 'var(--text-primary)',
                          cursor: 'pointer',
                        }}
                      >
                        {value}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
          <ul id={listId} role="listbox" aria-label="Voices" style={{ listStyle: 'none', margin: 0, padding: '0.25rem 0', overflowY: 'auto' }}>
            {rows.map((row) => {
              if (row.kind === 'show-all') {
                return (
                  <li key={row.key} role="presentation" style={{ padding: '0.25rem 0.5rem' }}>
                    <button
                      type="button"
                      className="btn-ghost"
                      // The row goes away once pressed: focus returns to the search so Escape and arrows still work.
                      onClick={() => { setShowAll(true); searchRef.current?.focus(); }}
                      style={{ width: '100%', justifyContent: 'flex-start', fontSize: 'var(--type-callout)', color: 'var(--action-primary)' }}
                    >
                      Show all voices ({row.total})
                    </button>
                  </li>
                );
              }
              if (row.kind === 'heading') {
                return (
                  <li key={row.key} role="presentation" style={{ padding: '0.4rem 0.75rem 0.2rem', fontSize: 'var(--type-micro)', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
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
                    id={optionId(index)}
                    role="option"
                    aria-selected={row.value === value}
                    aria-label={row.subtitle ? `${row.label}, ${row.subtitle}` : row.label}
                    aria-disabled={isDisabled || undefined}
                    title={row.option?.disabled_reason || undefined}
                    onClick={() => choose(row)}
                    className="voice-picker__option"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      padding: '0.45rem 0.75rem',
                      fontSize: 'var(--type-callout)',
                      color: isDisabled ? 'var(--text-muted)' : 'var(--text-primary)',
                      cursor: isDisabled ? 'not-allowed' : 'pointer',
                      fontWeight: row.value === value ? 600 : 400,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'center',
                    }}
                  >
                    <span style={{ overflowWrap: 'anywhere' }}>{row.label}</span>
                    {row.subtitle && (
                      <span style={{ fontSize: 'var(--type-caption)', fontWeight: 400, color: isDisabled ? 'var(--text-secondary)' : 'var(--text-muted)' }}>{row.subtitle}</span>
                    )}
                  </div>
                  {row.option && <VoicePreviewButton url={row.option.preview_url} name={row.label} />}
                </li>
              );
            })}
            {optionRows.length === 0 && (
              <li role="presentation" style={{ padding: '0.75rem', fontSize: 'var(--type-callout)', color: 'var(--text-muted)' }}>
                No voices match.
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
};
