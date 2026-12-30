import { useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { ArrowUpCircle, ChevronDown, Clapperboard, MoreHorizontal, MousePointer2, Pause, Pipette, Play, Plus, Sparkles, Trash2 } from 'lucide-react';
import { ColorSwatchPicker } from '@/components/forms/ColorSwatchPicker';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { usePlayerBus, loadAndPlay, pause as pauseBus } from '@/store/playerBus';
import { useRovingTabindex } from '@/hooks/useRovingTabindex';
import { SegmentedControl } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/SegmentedControl';
import { ToolbarMenu } from '@/pages/ChapterEditor/components/DirectorsConsole/ToolbarMenu';
import { isStageDirection, type BrushSize, type CastToolKind } from '@/pages/ChapterEditor/castBrush';
import type { Character, ChapterSegment, ScriptSpan, Speaker, SpeakerProfile, TtsEngine } from '@/types';
import type { VoiceOption } from '@/utils/voiceProfiles';
import { firstStartReason } from '@/utils/firstStart';
import {
  formatVoiceEngineLabel,
  getDefaultEngineId,
  getDefaultVoiceProfileName,
  getVariantDisplayName,
  getVoiceProfileEngine,
  isDefaultVoiceProfile,
} from '@/utils/voiceProfiles';
import type { SheetAnchor } from './AddVoiceSheet';

export const CLEAR_ASSIGNMENT = 'CLEAR_ASSIGNMENT';

interface CastPaletteProps {
  characters: Character[];
  segments: ChapterSegment[];
  /** Script lines; when given, counts skip stage directions. */
  spans?: ScriptSpan[];
  speakers: Speaker[];
  speakerProfiles: SpeakerProfile[];
  engines?: TtsEngine[];
  selectedCharacterId: string | null;
  setSelectedCharacterId: (id: string | null) => void;
  selectedProfileName: string | null;
  setSelectedProfileName: (name: string | null) => void;
  onUpdateCharacterColor: (id: string, color: string) => void;
  allowDisarm?: boolean;
  /** The active chapter: splits the cast into this chapter's and everyone else. */
  currentChapterId?: string | null;
  onPromoteCharacter?: (characterId: string) => void;
  onDeleteCharacter?: (characterId: string) => void;
  /** Chapter-level default voice override. */
  localVoice?: string;
  availableVoices?: VoiceOption[];
  /** Opens the Add voice sheet anchored to the Add voice row. */
  onOpenAddVoice?: (anchor: SheetAnchor) => void;
  /** Opens the same sheet to choose the Narrator's voice. */
  onOpenNarratorVoice?: (anchor: SheetAnchor) => void;
  /** Book characters picked from the sheet: listed in this chapter before they have lines. */
  extraInChapterIds?: ReadonlySet<string>;
  narratorEngineLabel?: string;
  narratorPreviewUrl?: string | null;
  /** Resolved name of the voice the Narrator uses when nothing overrides it. */
  chapterDefaultVoiceName?: string;
  /** Cast tool controls; omitted outside the chapter workspace. */
  tool?: CastToolKind;
  onToolChange?: (tool: CastToolKind) => void;
  brushSize?: BrushSize;
  onBrushSizeChange?: (size: BrushSize) => void;
  matchVoiceArmed?: boolean;
  onMatchVoiceChange?: (armed: boolean) => void;
  /**
   * `list` (default): the full inspector. `chips`: the phone's collapsed voice
   * sheet, one capsule per voice in this chapter plus "+ Voice" (M3).
   */
  layout?: 'list' | 'chips';
}

const TOOL_OPTIONS: { value: CastToolKind; label: string }[] = [
  { value: 'select', label: 'Select' },
  { value: 'voice', label: 'Voice' },
  { value: 'stage', label: 'Stage' },
  { value: 'cue', label: 'Cue' },
];

const BRUSH_OPTIONS: { value: BrushSize; label: string }[] = [
  { value: 'word', label: 'Word' },
  { value: 'sentence', label: 'Sentence' },
  { value: 'paragraph', label: 'Paragraph' },
];


function plural(count: number): string {
  return `${count} line${count === 1 ? '' : 's'}`;
}

interface VoiceInfo {
  speaker: Speaker | undefined;
  variants: SpeakerProfile[];
  defaultProfileName: string | null;
}

function voiceInfoFor(char: Character, speakers: Speaker[], speakerProfiles: SpeakerProfile[]): VoiceInfo {
  const charProfile = speakerProfiles.find((p) => p.name === char.speaker_profile_name);
  const baseName = (char.speaker_profile_name ?? '').split(' - ')[0];
  const speaker =
    (charProfile ? speakers.find((s) => s.id === charProfile.speaker_id) : undefined) ||
    speakers.find((s) => s.name === char.speaker_profile_name) ||
    speakers.find((s) => s.name === baseName);
  const variants = speaker ? speakerProfiles.filter((p) => p.speaker_id === speaker.id) : [];
  const defaultProfileName = charProfile?.name ?? getDefaultVoiceProfileName(variants);
  return { speaker, variants, defaultProfileName };
}

function engineProblem(profile: SpeakerProfile | undefined, engines: TtsEngine[]): string | undefined {
  if (!profile) return undefined;
  const engineId = getVoiceProfileEngine(profile) || getDefaultEngineId(engines) || (engines[0]?.engine_id || '');
  const engine = engines.find((e) => e.engine_id === engineId);
  if (engine && engine.enabled && engine.status === 'ready') return undefined;
  const engineLabel = engine?.display_name || formatVoiceEngineLabel(engineId);
  if (!engine) return `Engine ${engineId} not found`;
  const waiting = firstStartReason(engine);
  if (waiting) return waiting;
  if (!engine.enabled) return `Engine ${engineLabel} is disabled`;
  return `Engine ${engineLabel} is ${engine.status.replace('_', ' ')}`;
}

/**
 * The Cast inspector: the tool control at the top (one segmented control),
 * then the cast as one inset list (Narrator first, as the book default), the
 * selected row being the loaded brush with its variation switch under it,
 * then the two pinned annotation brushes and the brush-size menu. On a phone
 * the collapsed sheet shows the cast as capsules instead.
 */
export function CastPalette({
  characters,
  segments,
  spans,
  speakers,
  speakerProfiles,
  engines = [],
  selectedCharacterId,
  setSelectedCharacterId,
  selectedProfileName,
  setSelectedProfileName,
  onUpdateCharacterColor,
  allowDisarm = true,
  currentChapterId,
  onPromoteCharacter,
  onDeleteCharacter,
  localVoice,
  availableVoices = [],
  onOpenAddVoice,
  onOpenNarratorVoice,
  extraInChapterIds,
  narratorEngineLabel,
  narratorPreviewUrl = null,
  chapterDefaultVoiceName,
  tool,
  onToolChange,
  brushSize,
  onBrushSizeChange,
  matchVoiceArmed = false,
  onMatchVoiceChange,
  layout = 'list',
}: CastPaletteProps) {
  const playerBus = usePlayerBus();
  const voiceTool = !tool || tool === 'voice';

  const { narratorCount, countByCharacter } = useMemo(() => {
    const counts: Record<string, number> = {};
    let narrator = 0;
    if (spans) {
      for (const span of spans) {
        if (isStageDirection(span)) continue;
        if (span.character_id) counts[span.character_id] = (counts[span.character_id] || 0) + 1;
        else narrator += 1;
      }
    } else {
      for (const segment of segments) {
        if (segment.character_id) counts[segment.character_id] = (counts[segment.character_id] || 0) + 1;
        else narrator += 1;
      }
    }
    return { narratorCount: narrator, countByCharacter: counts };
  }, [spans, segments]);

  const { inChapter, temps, everyoneElse } = useMemo(() => {
    if (!currentChapterId) return { inChapter: characters, temps: [] as Character[], everyoneElse: [] as Character[] };
    const used = new Set([...Object.keys(countByCharacter), ...(extraInChapterIds ?? [])]);
    const t1: Character[] = [];
    const t2: Character[] = [];
    const t3: Character[] = [];
    for (const char of characters) {
      if (extraInChapterIds?.has(char.id) && char.chapter_id !== currentChapterId) t1.push(char);
      else if (char.chapter_id === currentChapterId) t2.push(char);
      else if (!char.chapter_id && used.has(char.id)) t1.push(char);
      else if (!char.chapter_id) t3.push(char);
      // A character scoped to another chapter never shows here.
    }
    return { inChapter: t1, temps: t2, everyoneElse: t3 };
  }, [characters, currentChapterId, countByCharacter, extraInChapterIds]);

  const castRows = useMemo(() => [...inChapter, ...temps], [inChapter, temps]);
  const tempIds = useMemo(() => new Set(temps.map((char) => char.id)), [temps]);

  const narratorArmed = voiceTool && selectedCharacterId === CLEAR_ASSIGNMENT;
  const anchorFrom = (el: HTMLElement): SheetAnchor => {
    const rect = el.getBoundingClientRect();
    return { top: rect.top, left: rect.left, bottom: rect.bottom };
  };
  const narratorVoice = localVoice
    ? (availableVoices.find((option) => option.value === localVoice)?.name ?? localVoice)
    : (chapterDefaultVoiceName ?? '');
  const narratorSubtitle = [localVoice ? 'Chapter voice' : 'Book default', narratorVoice || null, narratorEngineLabel || null].filter(Boolean).join(' · ');

  const disarm = () => {
    setSelectedCharacterId(null);
    setSelectedProfileName(null);
    onToolChange?.('select');
  };

  const armNarrator = () => {
    if (narratorArmed && allowDisarm) {
      disarm();
      return;
    }
    setSelectedCharacterId(CLEAR_ASSIGNMENT);
    setSelectedProfileName(null);
    onToolChange?.('voice');
  };

  const armCharacter = (char: Character, profileName?: string | null) => {
    const info = voiceInfoFor(char, speakers, speakerProfiles);
    if (profileName === undefined && allowDisarm && voiceTool && selectedCharacterId === char.id) {
      disarm();
      return;
    }
    setSelectedCharacterId(char.id);
    setSelectedProfileName(profileName ?? info.defaultProfileName);
    onToolChange?.('voice');
  };

  const addVoiceIndex = castRows.length + 1;
  const castRoving = useRovingTabindex({
    itemCount: castRows.length + (onOpenAddVoice ? 2 : 1),
    onActivate: (index) => {
      if (index === 0) armNarrator();
      else if (index === addVoiceIndex) addVoiceRef.current?.click();
      else {
        const char = castRows[index - 1];
        if (char) armCharacter(char);
      }
    },
  });

  const addVoiceRef = useRef<HTMLButtonElement | null>(null);
  const pinnedRoving = useRovingTabindex({
    itemCount: 2,
    onActivate: (index) => onToolChange?.(index === 0 ? 'stage' : 'cue'),
  });

  const renderPreview = (char: Character, profile: SpeakerProfile | undefined) =>
    renderPreviewButton(char.name, profile?.preview_url ?? null, `${char.name} — ${getVariantDisplayName(profile)}`);

  const renderPreviewButton = (who: string, previewUrl: string | null, title: string) => {
    const playing = Boolean(previewUrl) && playerBus.scope === 'preview' && playerBus.audioUrl === previewUrl && playerBus.playing;
    return (
      <button
        type="button"
        className="cast-row__icon-btn"
        tabIndex={-1}
        disabled={!previewUrl}
        aria-label={playing ? `Pause ${who} preview` : `Play ${who} preview`}
        title={previewUrl ? 'Preview voice' : 'No preview recorded'}
        onClick={(event) => {
          event.stopPropagation();
          if (!previewUrl) return;
          if (playing) {
            pauseBus();
            return;
          }
          loadAndPlay({ scope: 'preview', title, subtitle: 'Voice preview', audioUrl: previewUrl });
        }}
      >
        {playing ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
      </button>
    );
  };

  // The switch offers this voice's own variants by name (the Voices page's
  // names), default first. Three fit as segments; more become a pop-up menu.
  const renderVariantSwitch = (char: Character, info: VoiceInfo, activeProfileName: string | null) => {
    const ordered = [...info.variants].sort((a, b) => Number(isDefaultVoiceProfile(b)) - Number(isDefaultVoiceProfile(a)));
    const value = activeProfileName ?? info.defaultProfileName;
    if (ordered.length > 3) {
      return (
        <select
          className="cast-row__detail cast-row__variant-select"
          aria-label={`${char.name} variation`}
          data-testid="variation-switch"
          value={value ?? ''}
          onChange={(event) => armCharacter(char, event.target.value)}
        >
          {ordered.map((profile) => (
            <option key={profile.name} value={profile.name}>{getVariantDisplayName(profile)}</option>
          ))}
        </select>
      );
    }
    return (
      <SegmentedControl<string>
        label={`${char.name} variation`}
        testId="variation-switch"
        className="cast-row__detail"
        fill
        value={value}
        onChange={(profileName) => armCharacter(char, profileName)}
        options={ordered.map((profile) => ({ value: profile.name, label: getVariantDisplayName(profile) }))}
      />
    );
  };

  const renderCharacterRow = (char: Character, rovingIndex?: number): ReactNode => {
    const info = voiceInfoFor(char, speakers, speakerProfiles);
    const armed = voiceTool && selectedCharacterId === char.id;
    const activeProfileName = armed && selectedProfileName ? selectedProfileName : info.defaultProfileName;
    const activeProfile = speakerProfiles.find((p) => p.name === activeProfileName);
    const voiceName = info.speaker?.name ?? (char.speaker_profile_name || 'No voice');
    const variantName = activeProfile ? getVariantDisplayName(activeProfile) : 'Default';
    const subtitle = [voiceName, variantName !== 'Default' ? variantName : null].filter(Boolean).join(' · ');
    const count = countByCharacter[char.id] || 0;
    const roving = rovingIndex !== undefined ? castRoving.getItemProps(rovingIndex) : undefined;
    const problem = engineProblem(activeProfile, engines);
    const isTemp = tempIds.has(char.id);

    return (
      <li key={char.id} onKeyDown={(event) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
        const row = event.currentTarget.querySelector('.cast-row__line');
        const main = row?.querySelector<HTMLButtonElement>('.cast-row__main');
        const color = row?.querySelector<HTMLButtonElement>('.color-swatch-picker__dot');
        const preview = row?.querySelector<HTMLButtonElement>('.cast-row__icon-btn:not(:disabled)');
        const menu = row?.querySelector<HTMLButtonElement>('button[aria-label^="More actions"]');
        const actions = [main, color, preview, menu].filter((button): button is HTMLButtonElement => Boolean(button));
        const index = actions.indexOf(document.activeElement as HTMLButtonElement);
        const next = index + (event.key === 'ArrowRight' ? 1 : -1);
        if (index >= 0 && actions[next]) { event.preventDefault(); actions[next].focus(); }
      }} className={`cast-row${armed ? ' cast-row--armed' : ''}`} data-testid={`cast-row-${char.id}`}>
        <div className="cast-row__line">
          <ColorSwatchPicker
            value={char.color || 'var(--text-muted)'}
            onChange={(color) => onUpdateCharacterColor(char.id, color)}
            shape="dot"
            tabIndex={-1}
            label={`Change ${char.name}'s color`}
          />
          <button
            type="button"
            className="cast-row__main"
            aria-pressed={armed}
            title={problem}
            onClick={() => armCharacter(char)}
            {...(roving ? { tabIndex: roving.tabIndex, onKeyDown: roving.onKeyDown, onFocus: roving.onFocus, ref: roving.ref } : {})}
          >
            <span className="cast-row__title">
              {char.name}
              {isTemp && <span className="cast-row__tag">This chapter</span>}
            </span>
            <span className="cast-row__subtitle">{subtitle}</span>
          </button>
          {count > 0 && (
            <span className="cast-row__count" aria-label={`${plural(count)} assigned`}>{count}</span>
          )}
          {renderPreview(char, activeProfile)}
          {isTemp && (onPromoteCharacter || onDeleteCharacter) && (
            <ActionMenu
              entityLabel={char.name}
              tabIndex={-1}
              trigger={<MoreHorizontal size={14} aria-hidden="true" className="cast-row__menu-icon" />}
              items={[
                ...(onPromoteCharacter ? [{ label: 'Promote to book cast', icon: ArrowUpCircle, onClick: () => onPromoteCharacter(char.id) }] : []),
                ...(onDeleteCharacter ? [{ label: 'Delete character', icon: Trash2, isDestructive: true, onClick: () => onDeleteCharacter(char.id) }] : []),
              ]}
            />
          )}
        </div>
        {armed && info.variants.length > 1 && renderVariantSwitch(char, info, activeProfileName)}
      </li>
    );
  };


  const brushLabel = BRUSH_OPTIONS.find((option) => option.value === (brushSize ?? 'sentence'))?.label ?? 'Sentence';
  const brushMenu = onBrushSizeChange ? (
    <div className="cast-inspector__brush">
      <span>Brush size</span>
      <ToolbarMenu
        label={`Brush size: ${brushLabel}`}
        triggerClassName="cast-inspector__brush-trigger"
        testId="brush-size"
        align="start"
        trigger={<><span>{brushLabel}</span><ChevronDown size={12} aria-hidden="true" /></>}
        entries={BRUSH_OPTIONS.map((option) => ({
          kind: 'check' as const,
          id: `brush-${option.value}`,
          role: 'menuitemradio' as const,
          label: option.label,
          checked: option.value === (brushSize ?? 'sentence'),
          onSelect: () => onBrushSizeChange(option.value),
        }))}
      />
    </div>
  ) : null;

  if (layout === 'chips') {
    return (
      <div className="cast-chips" role="group" aria-label="Voices" data-testid="cast-chips">
        <button
          type="button"
          className={`cast-chip cast-chip--narrator${narratorArmed ? ' cast-chip--armed' : ''}`}
          aria-pressed={narratorArmed}
          onClick={armNarrator}
        >
          Narrator
        </button>
        {castRows.map((char) => {
          const armed = voiceTool && selectedCharacterId === char.id;
          return (
            <button
              key={char.id}
              type="button"
              className={`cast-chip${armed ? ' cast-chip--armed' : ''}`}
              style={char.color ? ({ '--chip-color': char.color } as CSSProperties) : undefined}
              aria-pressed={armed}
              onClick={() => armCharacter(char)}
            >
              <span className="cast-chip__dot" aria-hidden="true" />
              {char.name}
            </button>
          );
        })}
        {onOpenAddVoice && (
          <button
            type="button"
            className="cast-chip cast-chip--add"
            aria-haspopup="dialog"
            onClick={(event) => onOpenAddVoice(anchorFrom(event.currentTarget))}
          >
            <Plus size={12} aria-hidden="true" /> Voice
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="cast-inspector" aria-label="Cast">
      {onToolChange && (
        <div className="cast-inspector__tools">
          <SegmentedControl<CastToolKind>
            label="Tool"
            testId="cast-tool-switch"
            fill
            value={tool ?? 'select'}
            onChange={(next) => {
              onMatchVoiceChange?.(false);
              onToolChange(next);
            }}
            options={TOOL_OPTIONS}
          />
          {onMatchVoiceChange && (
            <button
              type="button"
              className="workspace-toolbar__icon-btn"
              aria-pressed={matchVoiceArmed}
              aria-label="Match Voice: click a line to load its voice (or Alt-click any time)"
              title="Match Voice (Alt-click a line)"
              data-testid="match-voice"
              onClick={() => onMatchVoiceChange(!matchVoiceArmed)}
            >
              <Pipette size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      <h2 className="cast-inspector__caption">In this chapter</h2>
      <ul className="cast-list" aria-label="Cast">
        <li onKeyDown={(event) => {
          if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
          const main = event.currentTarget.querySelector<HTMLButtonElement>('.cast-row__main');
          const preview = event.currentTarget.querySelector<HTMLButtonElement>('.cast-row__icon-btn:not(:disabled)');
          const change = event.currentTarget.querySelector<HTMLButtonElement>('.cast-row__change-voice');
          const actions = [main, preview, change].filter((button): button is HTMLButtonElement => Boolean(button));
          const index = actions.indexOf(document.activeElement as HTMLButtonElement);
          const next = index + (event.key === 'ArrowRight' ? 1 : -1);
          if (index >= 0 && actions[next]) { event.preventDefault(); actions[next].focus(); }
        }} className={`cast-row${narratorArmed ? ' cast-row--armed' : ''}`} data-testid="cast-row-narrator">
          <div className="cast-row__line">
            <span className="cast-row__dot cast-row__dot--narrator" aria-hidden="true" />
            <button
              type="button"
              className="cast-row__main"
              aria-pressed={narratorArmed}
              title="Paint lines back to the narrator"
              onClick={armNarrator}
              {...castRoving.getItemProps(0)}
            >
              <span className="cast-row__title">Narrator</span>
              <span className="cast-row__subtitle">{narratorSubtitle}</span>
            </button>
            {narratorCount > 0 && (
              <span className="cast-row__count" aria-label={`${plural(narratorCount)} read by the narrator`}>{narratorCount}</span>
            )}
            {renderPreviewButton('Narrator', narratorPreviewUrl, narratorVoice || 'Narrator')}
          </div>
          {narratorArmed && onOpenNarratorVoice && (
            <button
              type="button"
              className="cast-row__detail cast-row__change-voice"
              data-testid="narrator-voice"
              tabIndex={-1}
              onClick={(event) => onOpenNarratorVoice(anchorFrom(event.currentTarget))}
            >
              {localVoice ? 'Voice for this chapter' : 'Book default voice'}: <strong>{narratorVoice || 'not set'}</strong> · Change…
            </button>
          )}
        </li>
        {castRows.map((char, index) => renderCharacterRow(char, index + 1))}
        {onOpenAddVoice && (() => {
          const addRoving = castRoving.getItemProps(addVoiceIndex);
          return (
            <li className="cast-row" data-testid="cast-row-add-voice">
              <div className="cast-row__line">
                <Plus size={14} className="cast-row__glyph cast-row__glyph--accent" aria-hidden="true" />
                <button
                  type="button"
                  className="cast-row__main cast-row__main--accent"
                  aria-keyshortcuts="A"
                  aria-haspopup="dialog"
                  onClick={(event) => onOpenAddVoice(anchorFrom(event.currentTarget))}
                  tabIndex={addRoving.tabIndex}
                  onKeyDown={addRoving.onKeyDown}
                  onFocus={addRoving.onFocus}
                  ref={(el) => {
                    addVoiceRef.current = el;
                    addRoving.ref(el);
                  }}
                >
                  <span className="cast-row__title">Add voice</span>
                </button>
                <kbd className="cast-row__key">A</kbd>
              </div>
            </li>
          );
        })()}
      </ul>
      {castRows.length === 0 && (
        <p className="cast-inspector__hint">No cast yet. Every line reads in the narrator&apos;s voice.</p>
      )}

      {everyoneElse.length > 0 && (
        <details className="cast-inspector__also">
          <summary>Also in this book ({everyoneElse.length})</summary>
          <ul className="cast-list">
            {everyoneElse.map((char) => renderCharacterRow(char))}
          </ul>
        </details>
      )}

      {onToolChange && (
        <>
          <h2 className="cast-inspector__caption">Performance</h2>
          <ul className="cast-list" aria-label="Performance">
            <li className={`cast-row${tool === 'stage' ? ' cast-row--armed' : ''}`} data-testid="cast-row-stage">
              <div className="cast-row__line">
                <Clapperboard size={14} className="cast-row__glyph" aria-hidden="true" />
                <button
                  type="button"
                  className="cast-row__main"
                  aria-pressed={tool === 'stage'}
                  aria-keyshortcuts="S"
                  onClick={() => onToolChange(tool === 'stage' ? 'select' : 'stage')}
                  {...pinnedRoving.getItemProps(0)}
                >
                  <span className="cast-row__title">Stage Direction</span>
                  <span className="cast-row__subtitle">Shown in the text, never read aloud</span>
                </button>
                <kbd className="cast-row__key">S</kbd>
              </div>
            </li>
            <li className={`cast-row${tool === 'cue' ? ' cast-row--armed' : ''}`} data-testid="cast-row-cue">
              <div className="cast-row__line">
                <Sparkles size={14} className="cast-row__glyph" aria-hidden="true" />
                <button
                  type="button"
                  className="cast-row__main"
                  aria-pressed={tool === 'cue'}
                  aria-keyshortcuts="P"
                  onClick={() => onToolChange(tool === 'cue' ? 'select' : 'cue')}
                  {...pinnedRoving.getItemProps(1)}
                >
                  <span className="cast-row__title">Performance Cue</span>
                  <span className="cast-row__subtitle">Emotion and delivery for a line</span>
                </button>
                <kbd className="cast-row__key">P</kbd>
              </div>
            </li>
          </ul>
        </>
      )}

      {tool === 'select' && onToolChange && (
        <p className="cast-inspector__hint">
          <MousePointer2 size={12} aria-hidden="true" /> Pick a voice or a brush, then click lines in the text.
        </p>
      )}
      {brushMenu}
    </div>
  );
}
