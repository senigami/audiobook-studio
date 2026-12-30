import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Pause, Play, X } from 'lucide-react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { api } from '@/api';
import { usePlayerBus, loadAndPlay, pause as pauseBus } from '@/store/playerBus';
import type { Character, Speaker, SpeakerProfile, TtsEngine } from '@/types';
import { formatVoiceEngineLabel, getDefaultVoiceProfileName, getVoiceProfileEngine } from '@/utils/voiceProfiles';

export interface SheetAnchor {
  top: number;
  left: number;
  bottom: number;
}

/** A voice the sheet can offer: one already in the library, or an engine's stock voice. */
export type VoiceChoice =
  | { kind: 'library'; profileName: string; name: string; engineLabel: string; previewUrl: string | null }
  | { kind: 'stock'; engineId: string; voiceId: string; name: string; engineLabel: string; previewUrl: string | null };

export interface NewCharacterRequest {
  name: string;
  voice: VoiceChoice;
  scope: 'book' | 'chapter';
}

interface AddVoiceSheetProps {
  /** cast: add a character; narrator: choose the Narrator's voice for this chapter. */
  mode: 'cast' | 'narrator';
  anchor: SheetAnchor | null;
  characters: Character[];
  /** Characters already in this chapter's cast list; the sheet does not offer them again. */
  inChapterIds?: ReadonlySet<string>;
  currentChapterId: string | null;
  /** 1-based chapter numbers, for "Ch N only" tags. */
  chapterNumberById: Map<string, number>;
  speakers: Speaker[];
  speakerProfiles: SpeakerProfile[];
  engines: TtsEngine[];
  onPickCharacter: (char: Character) => void;
  onPromote: (char: Character) => void;
  onCreate: (request: NewCharacterRequest) => void;
  onPickNarratorVoice: (voice: VoiceChoice | null) => void;
  onClose: () => void;
}

interface StockVoice {
  id: string;
  name: string;
  preview_url: string | null;
}

type Row =
  | { key: string; section: 'book'; char: Character }
  | { key: string; section: 'other'; char: Character }
  | { key: string; section: 'library' | 'chapter-voice' | 'book-voice'; voice: VoiceChoice; usedBy?: string }
  | { key: string; section: 'default' };

const SECTION_TITLES: Record<Row['section'], string> = {
  default: 'Narrator',
  'chapter-voice': 'In this chapter',
  'book-voice': 'In this book',
  book: 'In this book',
  other: 'From other chapters',
  library: 'Library',
};

/** Library rows shown before "Show all voices" while nothing is typed. */
const LIBRARY_PREVIEW_COUNT = 20;

// Mirrors .add-voice-sheet width and max-height, for placement only.
const SHEET_WIDTH = 340;
const SHEET_MAX_HEIGHT = 420;
const SHEET_GAP = 8;

function engineHasStockVoices(engine: TtsEngine): boolean {
  const features = engine.behavior?.features;
  return Array.isArray(features) && features.includes('stock_voices') && engine.enabled && engine.status === 'ready';
}

function matches(needle: string, ...haystack: Array<string | null | undefined>): boolean {
  if (!needle) return true;
  return haystack.some((value) => value?.toLowerCase().includes(needle));
}

/**
 * Search sheet for adding a voice to the chapter's cast (or choosing the
 * Narrator's voice). Sections appear as you type: book characters, chapter-
 * only characters from other chapters, and voices in the library including
 * engine stock voices. Arrow keys move the highlight, Return picks it, Esc
 * closes. Picking a library voice for the cast asks for a name and whether
 * the character is for the whole book or this chapter only.
 */
export function AddVoiceSheet({
  mode,
  anchor,
  characters,
  inChapterIds,
  currentChapterId,
  chapterNumberById,
  speakers,
  speakerProfiles,
  engines,
  onPickCharacter,
  onPromote,
  onCreate,
  onPickNarratorVoice,
  onClose,
}: AddVoiceSheetProps) {
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const [stockVoices, setStockVoices] = useState<VoiceChoice[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [draft, setDraft] = useState<{ voice: VoiceChoice; name: string; scope: 'book' | 'chapter' } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const titleId = useId();
  const bus = usePlayerBus();

  const stockEngines = useMemo(() => engines.filter(engineHasStockVoices), [engines]);
  const stockEngineKey = stockEngines.map((engine) => engine.engine_id).join('|');

  useEffect(() => {
    let cancelled = false;
    Promise.all(stockEngines.map((engine) => api.fetchEngineVoices(engine.engine_id)
      .then((data) => (data.voices ?? []).map((voice: StockVoice): VoiceChoice => ({
        kind: 'stock',
        engineId: engine.engine_id,
        voiceId: voice.id,
        name: voice.name,
        engineLabel: engine.display_name || formatVoiceEngineLabel(engine.engine_id),
        previewUrl: voice.preview_url ?? null,
      })))
      .catch(() => [] as VoiceChoice[])))
      .then((lists) => { if (!cancelled) setStockVoices(lists.flat()); });
    return () => { cancelled = true; };
  }, [stockEngineKey]);

  useEffect(() => {
    if (draft) nameRef.current?.focus();
    else searchRef.current?.focus();
  }, [draft]);

  const libraryVoices = useMemo<VoiceChoice[]>(() => speakers.map((speaker) => {
    const profiles = speakerProfiles.filter((profile) => profile.speaker_id === speaker.id);
    // A stored default can name a variant that no longer exists.
    const profileName = profiles.find((p) => p.name === speaker.default_profile_name)?.name
      || getDefaultVoiceProfileName(profiles) || profiles[0]?.name;
    const profile = profiles.find((p) => p.name === profileName);
    if (!profileName) return null;
    return {
      kind: 'library' as const,
      profileName,
      name: speaker.name,
      engineLabel: formatVoiceEngineLabel(getVoiceProfileEngine(profile) ?? ''),
      previewUrl: profile?.preview_url ?? null,
    };
  }).filter((voice): voice is Extract<VoiceChoice, { kind: 'library' }> => voice !== null), [speakers, speakerProfiles]);

  const allVoices = useMemo(() => [...libraryVoices, ...stockVoices], [libraryVoices, stockVoices]);
  const { rows, libraryCount } = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const out: Row[] = [];
    if (mode === 'narrator') {
      if (matches(needle, 'book default', 'project default')) out.push({ key: 'default', section: 'default' });
    } else {
      characters
        .filter((char) => !char.chapter_id && !inChapterIds?.has(char.id) && matches(needle, char.name, char.speaker_profile_name))
        .forEach((char) => out.push({ key: `book-${char.id}`, section: 'book', char }));
      characters
        .filter((char) => char.chapter_id && char.chapter_id !== currentChapterId && matches(needle, char.name, char.speaker_profile_name))
        .forEach((char) => out.push({ key: `other-${char.id}`, section: 'other', char }));
    }
    const keyOf = (voice: VoiceChoice) => (voice.kind === 'library' ? `lib-${voice.profileName}` : `stock-${voice.engineId}-${voice.voiceId}`);
    const found = allVoices.filter((voice) => matches(needle, voice.name, voice.engineLabel));
    // Choosing the Narrator's voice: voices the chapter's cast, then the book's
    // cast, already use come first, each saying who uses it.
    if (mode === 'narrator') {
      const usersOf = (inChapter: boolean) => {
        const users = new Map<string, string[]>();
        characters.forEach((char) => {
          const here = Boolean(inChapterIds?.has(char.id)) || char.chapter_id === currentChapterId;
          if (here !== inChapter || !char.speaker_profile_name) return;
          if (!inChapter && char.chapter_id) return;
          users.set(char.speaker_profile_name, [...(users.get(char.speaker_profile_name) ?? []), char.name]);
        });
        return users;
      };
      const chapterUsers = usersOf(true);
      const bookUsers = usersOf(false);
      const usedHere = found.filter((voice) => voice.kind === 'library' && chapterUsers.has(voice.profileName));
      const usedInBook = found.filter((voice) => voice.kind === 'library' && !chapterUsers.has(voice.profileName) && bookUsers.has(voice.profileName));
      usedHere.forEach((voice) => out.push({ key: keyOf(voice), section: 'chapter-voice', voice, usedBy: chapterUsers.get((voice as { profileName: string }).profileName)?.join(', ') }));
      usedInBook.forEach((voice) => out.push({ key: keyOf(voice), section: 'book-voice', voice, usedBy: bookUsers.get((voice as { profileName: string }).profileName)?.join(', ') }));
      const used = new Set([...usedHere, ...usedInBook]);
      const rest = found.filter((voice) => !used.has(voice));
      rest.filter((_voice, index) => Boolean(needle) || showAll || index < LIBRARY_PREVIEW_COUNT)
        .forEach((voice) => out.push({ key: keyOf(voice), section: 'library', voice }));
      return { rows: out, libraryCount: rest.length };
    }
    found
      .filter((_voice, index) => Boolean(needle) || showAll || index < LIBRARY_PREVIEW_COUNT)
      .forEach((voice) => out.push({ key: keyOf(voice), section: 'library', voice }));
    return { rows: out, libraryCount: found.length };
  }, [query, mode, characters, inChapterIds, currentChapterId, allVoices, showAll]);
  const libraryCut = !query.trim() && !showAll && libraryCount > LIBRARY_PREVIEW_COUNT;

  useEffect(() => {
    setHighlight((current) => Math.min(current, Math.max(rows.length - 1, 0)));
  }, [rows.length]);

  const choose = (row: Row) => {
    if (row.section === 'default') {
      onPickNarratorVoice(null);
      return;
    }
    if (row.section === 'book') {
      onPickCharacter(row.char);
      return;
    }
    if (row.section === 'other') {
      onPromote(row.char);
      return;
    }
    if (mode === 'narrator') {
      onPickNarratorVoice(row.voice);
      return;
    }
    setDraft({ voice: row.voice, name: row.voice.name, scope: 'book' });
  };

  const copyVoiceOnly = (char: Character) => {
    const profileName = char.speaker_profile_name;
    const voice = libraryVoices.find((candidate) => candidate.kind === 'library' && candidate.profileName === profileName)
      ?? (profileName ? { kind: 'library' as const, profileName, name: profileName, engineLabel: '', previewUrl: null } : null);
    if (voice) setDraft({ voice, name: '', scope: 'book' });
  };

  const sheetRef = useRef<HTMLDialogElement>(null);
  useFocusTrap(sheetRef, true);

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (draft) setDraft(null);
      else onClose();
      return;
    }
    if (draft) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlight((current) => Math.min(current + 1, rows.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlight((current) => Math.max(current - 1, 0));
    } else if (event.key === 'Enter') {
      const row = rows[highlight];
      if (row) {
        event.preventDefault();
        choose(row);
      }
    }
  };

  const togglePreview = (url: string | null, title: string) => {
    if (!url) return;
    if (bus.scope === 'preview' && bus.audioUrl === url && bus.playing) {
      pauseBus();
      return;
    }
    loadAndPlay({ scope: 'preview', title, subtitle: 'Voice preview', audioUrl: url });
  };

  // Opens beside the row, toward the text, so the cast list stays in view;
  // below the row when there is no room to the left.
  const style = anchor && typeof window !== 'undefined'
    ? (anchor.left >= SHEET_WIDTH + 2 * SHEET_GAP
      ? { top: Math.max(SHEET_GAP, Math.min(anchor.top - SHEET_GAP, window.innerHeight - SHEET_MAX_HEIGHT - SHEET_GAP)), left: anchor.left - SHEET_WIDTH - SHEET_GAP }
      : { top: Math.min(anchor.bottom + SHEET_GAP, window.innerHeight - SHEET_MAX_HEIGHT - SHEET_GAP), left: Math.max(SHEET_GAP, Math.min(anchor.left, window.innerWidth - SHEET_WIDTH - SHEET_GAP)) })
    : undefined;

  let lastSection: Row['section'] | null = null;

  return (
    <dialog
      open
      ref={sheetRef}
      className="add-voice-sheet"
      aria-labelledby={titleId}
      data-testid="add-voice-sheet"
      style={style}
      onKeyDown={handleKeyDown}
    >
      <header className="add-voice-sheet__header">
        <h2 id={titleId} className="add-voice-sheet__title">{mode === 'narrator' ? 'Narrator voice' : draft ? 'New character' : 'Add voice'}</h2>
        <button type="button" className="workspace-toolbar__icon-btn" onClick={onClose} aria-label="Close">
          <X size={14} aria-hidden="true" />
        </button>
      </header>

      {draft ? (
        <form
          className="add-voice-sheet__form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!draft.name.trim()) return;
            onCreate({ name: draft.name.trim(), voice: draft.voice, scope: draft.scope });
          }}
        >
          <p className="add-voice-sheet__voice">
            Voice: <strong>{draft.voice.name}</strong>{draft.voice.engineLabel ? ` · ${draft.voice.engineLabel}` : ''}
          </p>
          <label className="add-voice-sheet__label">
            Name
            <input
              ref={nameRef}
              className="add-voice-sheet__input"
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              required
            />
          </label>
          <fieldset className="add-voice-sheet__scope">
            <legend className="sr-only">Where this character is used</legend>
            <label>
              <input type="radio" name="scope" checked={draft.scope === 'book'} onChange={() => setDraft({ ...draft, scope: 'book' })} />
              Whole book
            </label>
            <label>
              <input type="radio" name="scope" checked={draft.scope === 'chapter'} onChange={() => setDraft({ ...draft, scope: 'chapter' })} />
              This chapter only
            </label>
          </fieldset>
          <div className="add-voice-sheet__actions">
            <button type="button" className="btn-ghost" onClick={() => setDraft(null)}>Back</button>
            <button type="submit" className="btn-primary" disabled={!draft.name.trim()} data-testid="add-to-cast">Add to cast</button>
          </div>
        </form>
      ) : (
        <>
          <input
            ref={searchRef}
            className="add-voice-sheet__input"
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={rows[highlight] ? `${listId}-${rows[highlight].key}` : undefined}
            aria-label={mode === 'narrator' ? 'Search voices' : 'Search characters and voices'}
            placeholder={mode === 'narrator' ? 'Search voices' : 'Search characters and voices'}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setHighlight(0);
            }}
          />
          <ul id={listId} role="listbox" className="add-voice-sheet__list" aria-label="Results">
            {rows.length === 0 && <li className="add-voice-sheet__empty" role="presentation">Nothing matches.</li>}
            {rows.map((row, index) => {
              const heading = row.section !== lastSection ? SECTION_TITLES[row.section] : null;
              lastSection = row.section;
              const highlighted = index === highlight;
              const voiceRow = 'voice' in row ? row : null;
              const title = row.section === 'default' ? 'Book default'
                : voiceRow ? voiceRow.voice.name : (row as { char: Character }).char.name;
              const subtitle = row.section === 'default' ? 'Use the project voice'
                : voiceRow?.usedBy ? `Used by ${voiceRow.usedBy}`
                : voiceRow ? (voiceRow.voice.engineLabel || 'Voice')
                  : (row as { char: Character }).char.speaker_profile_name || 'No voice';
              const tag = row.section === 'other' && row.char.chapter_id
                ? `Ch ${chapterNumberById.get(row.char.chapter_id) ?? '?'} only`
                : null;
              const previewUrl = voiceRow ? voiceRow.voice.previewUrl : null;
              const playing = Boolean(previewUrl) && bus.scope === 'preview' && bus.audioUrl === previewUrl && bus.playing;
              return (
                <li key={row.key} role="presentation">
                  {heading && <div className="add-voice-sheet__section" role="presentation">{heading}</div>}
                  <div className={`add-voice-sheet__row${highlighted ? ' add-voice-sheet__row--highlighted' : ''}`}>
                    <div
                      id={`${listId}-${row.key}`}
                      role="option"
                      aria-selected={highlighted}
                      className="add-voice-sheet__choice"
                      onMouseEnter={() => setHighlight(index)}
                      onClick={() => choose(row)}
                    >
                      <span className="add-voice-sheet__name">{title}</span>
                      <span className="add-voice-sheet__sub">{subtitle}</span>
                    </div>
                    {tag && <span className="add-voice-sheet__tag">{tag}</span>}
                    {row.section === 'other' && (
                      <button type="button" className="btn-ghost add-voice-sheet__copy" tabIndex={-1} onClick={() => copyVoiceOnly(row.char)}>
                        Copy voice only
                      </button>
                    )}
                    {previewUrl && (
                      <button
                        type="button"
                        className="cast-row__icon-btn"
                        tabIndex={-1}
                        aria-label={`${playing ? 'Pause' : 'Play'} preview of ${title}`}
                        onClick={() => togglePreview(previewUrl, title)}
                      >
                        {playing ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
            {libraryCut && (
              <li role="presentation">
                <button type="button" className="btn-ghost add-voice-sheet__show-all" onClick={() => { setShowAll(true); searchRef.current?.focus(); }}>
                  Show all voices ({libraryCount})
                </button>
              </li>
            )}
          </ul>
        </>
      )}
    </dialog>
  );
}
