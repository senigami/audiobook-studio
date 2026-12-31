import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import type { Character, CharacterRollup, CharacterRollupRow, Speaker, SpeakerProfile, TtsEngine, VoiceMetadata } from '@/types';
import { api } from '@/api';
import { ArrowUpCircle, ChevronRight, Pencil, Plus, Trash2, User as UserIcon, Sparkles } from 'lucide-react';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { StatusCapsule, type StatusCapsuleTone } from '@/components/ui/StatusCapsule';
import { formatChapterRange } from '@/utils/chapterRange';
import { ColorSwatchPicker } from '@/components/forms/ColorSwatchPicker';
import '@/pages/Book/components/CharactersTab.css';
import { usePendingDeletes } from '@/hooks/usePendingDeletes';
import { CastingSuggestionsModal } from '@/components/CastingSuggestionsModal';
import { VoiceProfileSelect } from '@/pages/ChapterEditor/components/VoiceProfileSelect';
import { buildVoiceOptions } from '@/utils/voiceProfiles';
import { emitToast } from '@/utils/toast';
import { nextCharacterColor } from '@/utils/characterColors';

interface CharactersTabProps {
  projectId: string;
  speakers: Speaker[];
  speakerProfiles: SpeakerProfile[];
  engines?: TtsEngine[];
  /**
   * Optional non-deletable row (an `<li>`) listed alone under "Book default"
   * above the characters (the Narrator).
   */
  pinnedRow?: React.ReactNode | ((rollup: CharacterRollup | null) => React.ReactNode);
  /** Name of the voice a character with no voice of its own inherits (the book voice). */
  inheritedVoiceLabel?: string;
  inheritedVoiceValue?: string;
}

const plural = (count: number, word: string) => `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`;

/** Where a cast row's voice comes from, as its trailing capsule. */
function voiceSourceCapsule(char: Character): { label: string; tone: StatusCapsuleTone } {
  if (char.chapter_id) return { label: 'Temp', tone: 'warning' };
  if (char.speaker_profile_name) return { label: 'Own voice', tone: 'success' };
  return { label: 'Inherited', tone: 'neutral' };
}

function inheritedVoiceName(row: CharacterRollupRow | undefined, bookVoice: string | undefined): string {
  if (row?.voice_source === 'chapter' || row?.voice_source === 'mixed') return 'Chapter voice';
  return bookVoice || 'Book default';
}

export const CharactersTab: React.FC<CharactersTabProps> = ({ projectId, speakers, speakerProfiles, engines = [], pinnedRow, inheritedVoiceLabel, inheritedVoiceValue }) => {
  const [characters, setCharacters] = useState<Character[]>([]);
  const [loading, setLoading] = useState(true);
  const [rollup, setRollup] = useState<CharacterRollup | null>(null);

  // New character form
  const [newName, setNewName] = useState('');
  const [newVoice, setNewVoice] = useState('');
  // The user's own pick; until then, the next color no one in the book has.
  const [pickedColor, setNewColor] = useState<string | null>(null);
  const newColor = pickedColor ?? nextCharacterColor(characters);

  // AI casting — "Suggest voices for this character" (POST /api/voices/cast)
  const [voiceMetadataList, setVoiceMetadataList] = useState<VoiceMetadata[]>([]);
  const [castingCharacter, setCastingCharacter] = useState<Character | null>(null);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  // Escape cancels a rename: the blur that follows must not save it.
  const renameCancelled = useRef(false);
  // Enter or Escape ends a rename from the keyboard: focus goes back to that row, not the page.
  const refocusRowId = useRef<string | null>(null);
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  useEffect(() => {
    if (renamingId !== null || !refocusRowId.current) return;
    const id = refocusRowId.current;
    refocusRowId.current = null;
    rowRefs.current.get(id)?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
  }, [renamingId]);

  // Characters waiting out their undo window are hidden from the list.
  const { hiddenIds: hiddenCharacterIds, schedule: scheduleDelete } = usePendingDeletes();

  const rollupById = useMemo(
    () => new Map((rollup?.characters ?? []).map((row) => [row.character_id, row])),
    [rollup]
  );

  // Leads stay on top: most lines first once the counts are in.
  const visibleCharacters = useMemo(() => {
    const list = characters.filter(c => !hiddenCharacterIds.has(c.id));
    if (!rollup) return list;
    return [...list].sort((a, b) => (rollupById.get(b.id)?.line_count ?? 0) - (rollupById.get(a.id)?.line_count ?? 0));
  }, [characters, hiddenCharacterIds, rollup, rollupById]);

  const overriddenLines = useMemo(
    () => (rollup?.characters ?? []).reduce((sum, row) => sum + row.overridden_line_count, 0),
    [rollup]
  );

  const loadCharacters = async () => {
    setLoading(true);
    try {
      const chars = await api.fetchCharacters(projectId);
      setCharacters(chars);
      // Counts are decoration: a failed rollup must not hide the cast list.
      api.fetchCharacterRollup(projectId).then(setRollup).catch(() => setRollup(null));
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCharacters();
  }, [projectId]);

  useEffect(() => {
    api.listVoicesWithMetadata()
      .then(list => setVoiceMetadataList(Array.isArray(list) ? list : []))
      .catch(() => {
        // Non-fatal: the "Suggest voices" action degrades to an empty catalog message.
      });
  }, []);

  // Compute merged voices groupings
  const availableVoices = useMemo(() => {
    return buildVoiceOptions(speakerProfiles || [], speakers || [], engines, characters);
  }, [speakerProfiles, speakers, engines, characters]);

  // A voice's own display name, whoever uses it (the merged list renames cast voices).
  const voiceLabels = useMemo(() => new Map(
    buildVoiceOptions(speakerProfiles || [], speakers || [], engines)
      .map((opt) => [opt.value, opt.name] as const)
  ), [speakerProfiles, speakers, engines]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;

    try {
      await api.createCharacter(projectId, newName.trim(), newVoice || undefined, undefined, newColor);
      setNewName('');
      setNewVoice('');
      setNewColor(null);
      await loadCharacters();
    } catch (e) {
      console.error("Failed to create character", e);
      emitToast('Failed to create character.');
    }
  };

  const handleUpdateVoice = async (id: string, newProfile: string) => {
    try {
      // Optimistic update
      setCharacters(prev => prev.map(c => c.id === id ? { ...c, speaker_profile_name: newProfile || null } : c));
      await api.updateCharacter(id, undefined, newProfile || "");
      api.fetchCharacterRollup(projectId).then(setRollup).catch(() => setRollup(null));
    } catch (e) {
      console.error("Failed to update character voice", e);
      emitToast('Failed to update character voice.');
      loadCharacters(); // Revert on failure
    }
  };

  // Confirming an AI casting suggestion goes through the exact same real
  // assignment mutation as the manual voice dropdown above — it never auto-assigns.
  const handleAssignSuggestedVoice = useCallback((characterId: string, speakerProfileName: string) => {
    void handleUpdateVoice(characterId, speakerProfileName);
  }, []);

  const handleUpdateName = async (id: string, newNameStr: string) => {
      const trimmedName = newNameStr.trim();
      if (!trimmedName) return;
      try {
          // Optimistic update
          setCharacters(prev => prev.map(c => c.id === id ? { ...c, name: trimmedName } : c));
          await api.updateCharacter(id, trimmedName);
      } catch (e) {
          console.error("Failed to update character name", e);
          emitToast('Failed to update character name.');
          loadCharacters(); // Revert on failure
      }
  };

  const handleUpdateColor = async (id: string, color: string) => {
    try {
      setCharacters(prev => prev.map(c => c.id === id ? { ...c, color } : c));
      await api.updateCharacter(id, undefined, undefined, undefined, color);
    } catch (e) {
      console.error("Failed to update character color", e);
      emitToast('Failed to update character color.');
      loadCharacters();
    }
  };

  const handlePromote = async (id: string) => {
    try {
      setCharacters(prev => prev.map(c => c.id === id ? { ...c, chapter_id: null } : c));
      await api.promoteCharacter(id);
    } catch (e) {
      console.error("Failed to promote character", e);
      emitToast('Failed to promote character.');
      loadCharacters(); // Revert on failure
    }
  };

  const handleDelete = (id: string, name: string) => {
    // Hides the row now; the request waits for the undo window.
    scheduleDelete(id, {
      message: `Deleted "${name}"`,
      failureMessage: `Couldn't delete "${name}"`,
      run: async () => {
        await api.deleteCharacter(id);
        setCharacters(prev => prev.filter(c => c.id !== id));
        api.fetchCharacterRollup(projectId).then(setRollup).catch(() => setRollup(null));
      },
    });
  };

  return (
    <div style={{ padding: '0.5rem 0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <div>
          <h2 style={{ fontSize: 'var(--type-headline)', fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <UserIcon size={20} />
            Characters & Voices
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: 'var(--type-callout)', marginTop: '0.25rem' }}>
            Map character names to specific speakers. You can then assign sentences to these characters in the chapter editor.
          </p>
        </div>
      </div>

      {/* Add New */}
      <div style={{ background: 'var(--surface-light)', border: '1px solid var(--border)', borderRadius: '12px', padding: '1rem', marginBottom: '2rem' }}>
        <form onSubmit={handleAdd} className="add-character-form">
          <div className="add-character-form__color">
            <label style={{ display: 'block', fontSize: 'var(--type-caption)', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.4rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Color
            </label>
            <ColorSwatchPicker value={newColor} onChange={setNewColor} />
          </div>
          <div className="add-character-form__name">
            <label style={{ display: 'block', fontSize: 'var(--type-caption)', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.4rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Character Name
            </label>
            <input
              type="text"
              className="form-input"
              value={newName}
              onChange={e => setNewName(e.target.value)}
              placeholder="e.g. Wizard, Captain..."
              required
              style={{ width: '100%' }}
            />
          </div>
          <div className="add-character-form__speaker">
            <label style={{ display: 'block', fontSize: 'var(--type-caption)', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.4rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              SPEAKER
            </label>
            <div className="select-wrapper">
              <VoiceProfileSelect
                value={newVoice}
                onChange={setNewVoice}
                options={availableVoices}
                defaultLabel="Unassigned (Default Speaker)"
                inheritedValue={inheritedVoiceValue}
                ariaLabel="Speaker"
                style={{ width: '100%' }}
              />
            </div>
          </div>
          <button type="submit" className="btn-primary" disabled={!newName.trim()} title="Create Character">
            <Plus size={16} /> Add
          </button>
        </form>
      </div>

      {/* List */}
      {loading ? (
        <div style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '2rem' }}>Loading characters...</div>
      ) : (
        <>
          {pinnedRow && (
            <>
              <h3 className="cast-stage__caption">Book default</h3>
              <ul className="cast-stage__list" aria-label="Book default">
                {typeof pinnedRow === 'function' ? pinnedRow(rollup) : pinnedRow}
              </ul>
            </>
          )}
          <h3 className="cast-stage__caption">Characters</h3>
          {visibleCharacters.length === 0 ? (
            <p className="cast-stage__empty">No characters yet. Add one above, or in the chapter editor with Add voice.</p>
          ) : (
            <ul className="cast-stage__list" aria-label="Characters">
              {visibleCharacters.map(char => {
                const row = rollupById.get(char.id);
                const capsule = voiceSourceCapsule(char);
                const voiceName = char.speaker_profile_name
                  ? (voiceLabels.get(char.speaker_profile_name) ?? char.speaker_profile_name)
                  : inheritedVoiceName(row, inheritedVoiceLabel);
                // While counts load the subtitle is the voice alone; counts fill in without moving the row.
                const counts = !rollup ? [] : !row || row.line_count === 0
                  ? ['No lines yet']
                  : [plural(row.line_count, 'line'), formatChapterRange(row.chapters)].filter(Boolean);
                const subtitle = [voiceName, ...counts].join(' · ');
                return (
                  <li
                    key={char.id}
                    className="cast-stage-row"
                    data-testid={`cast-stage-row-${char.id}`}
                    ref={(node) => { if (node) rowRefs.current.set(char.id, node); else rowRefs.current.delete(char.id); }}
                  >
                    <ColorSwatchPicker
                      value={char.color || '#8b5cf6'}
                      onChange={(color) => handleUpdateColor(char.id, color)}
                      shape="dot"
                      label={`Change ${char.name}'s color`}
                    />
                    {renamingId === char.id ? (
                      <input
                        autoFocus
                        type="text"
                        className="form-input cast-stage-row__rename"
                        defaultValue={char.name}
                        aria-label={`Character name: ${char.name}`}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            refocusRowId.current = char.id;
                            e.currentTarget.blur();
                          }
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            refocusRowId.current = char.id;
                            renameCancelled.current = true;
                            setRenamingId(null);
                          }
                        }}
                        onBlur={(e) => {
                          setRenamingId(null);
                          if (renameCancelled.current) {
                            renameCancelled.current = false;
                            return;
                          }
                          if (e.target.value.trim() && e.target.value.trim() !== char.name) void handleUpdateName(char.id, e.target.value);
                        }}
                      />
                    ) : (
                      <VoiceProfileSelect
                        className="cast-stage-row__picker"
                        value={char.speaker_profile_name || ''}
                        onChange={val => handleUpdateVoice(char.id, val)}
                        options={availableVoices}
                        defaultLabel={`Inherit (${inheritedVoiceLabel || 'Book default'})`}
                        inheritedValue={inheritedVoiceValue}
                        rowTrigger={{
                          className: 'cast-stage-row__button',
                          ariaLabel: [char.name, voiceName, ...counts, capsule.label].join(', '),
                          content: (
                            <>
                              <span className="cast-stage-row__text">
                                <span className="cast-stage-row__title">{char.name}</span>
                                <span className="cast-stage-row__subtitle">{subtitle}</span>
                              </span>
                              <StatusCapsule tone={capsule.tone}>{capsule.label}</StatusCapsule>
                              <ChevronRight size={16} aria-hidden="true" className="cast-stage-row__chevron" />
                            </>
                          ),
                        }}
                      />
                    )}
                    <ActionMenu
                      entityLabel={char.name}
                      items={[
                        { label: 'Rename', icon: Pencil, onClick: () => { renameCancelled.current = false; setRenamingId(char.id); } },
                        { label: 'Suggest voices', icon: Sparkles, onClick: () => setCastingCharacter(char) },
                        ...(char.chapter_id ? [{ label: 'Promote to book cast', icon: ArrowUpCircle, onClick: () => void handlePromote(char.id) }] : []),
                        { label: 'Delete character', icon: Trash2, isDestructive: true, onClick: () => handleDelete(char.id, char.name) },
                      ]}
                    />
                  </li>
                );
              })}
            </ul>
          )}
          {overriddenLines > 0 && (
            <p className="cast-stage__note">
              {plural(overriddenLines, 'line')} {overriddenLines === 1 ? 'uses' : 'use'} a one-line voice override.
            </p>
          )}
        </>
      )}

      <CastingSuggestionsModal
        isOpen={!!castingCharacter}
        character={castingCharacter}
        voiceMetadataList={voiceMetadataList}
        speakers={speakers}
        speakerProfiles={speakerProfiles}
        engines={engines}
        onClose={() => setCastingCharacter(null)}
        onAssign={handleAssignSuggestedVoice}
      />
    </div>
  );
};
