/**
 * VariantSwitcher.tsx — voice-variant-tagging-and-ia task 008
 * (ARIA re-model: design-critique follow-up, 2026-07-15 — see
 * docs/code-map/queue/ for the changelog entry)
 *
 * Count-based variant switcher: renders a horizontal roving-tabindex
 * strip when a character has <=4 variants, or a vertical roving-tabindex
 * rail otherwise (see 01-map.md "Parts" > Variant switcher, Connection 7).
 * Both modes share one row subcomponent (name, engine·speed, performance-tag
 * chips, play/pause, default-star) so the two layouts can never drift apart
 * on default-star/tag-chip behavior.
 *
 * This is a single-select list of variants. Each row is a plain container
 * holding sibling buttons: play/pause, a select button (the name and
 * engine line, with `aria-current` on the selected one), the tag chips'
 * own "+N" overflow button when there are more than two, and the
 * default-star. No interactive element nests another (#578): the earlier
 * `role="listbox"` + `role="option"` model put the play and star buttons
 * inside the option, which axe reports as `nested-interactive`. The sr-only
 * aria-live announcement below tells screen-reader users which variant is
 * now shown, so no `aria-controls`/panel id is needed.
 *
 * Keyboard: ArrowLeft/ArrowRight + Home/End in strip mode, ArrowUp/ArrowDown
 * + Home/End in rail mode, automatic activation, moving focus to the new
 * row's select button. Roving tabindex governs all three buttons in a row
 * (`tabIndex={isActive ? 0 : -1}`), so an inactive row contributes zero Tab
 * stops. Tab into the widget reaches the active row's play button, then its
 * select button, then its default-star (DOM order matches visual order),
 * then exits (a row's "+N" tag-chip button, when shown, stays a Tab stop in
 * every row, as before). The keyboard focus ring is drawn around the whole
 * row (`theme/base.css`), where it was when the row itself took focus.
 * Clicking anywhere on a row that is not its play or star button still
 * selects it and moves focus to its select button (the row itself used to
 * take focus), so arrow keys work straight after a click.
 *
 * The default-star (INV-DEFAULT-1/INV-DEFAULT-2) is deliberately NOT the
 * same visual treatment as selection state, and NOT the same color/label as
 * the unrelated catalog-card global app-default control (task 011).
 *
 * H-4 (design-critique follow-up): color alone (accent-blue here vs. amber on
 * the catalog card's app-default star) isn't a reliable differentiator, so
 * this control uses a distinct icon shape too — `BadgeCheck` ("primary pick"
 * within this voice's variants) rather than `Star` ("app default" status,
 * which stays a `Star` on VoiceCatalogCard).
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Play, Pause, BadgeCheck } from 'lucide-react';
import type { SpeakerProfile } from '@/types';
import { VoicePillRow, type PillSpec } from '@/pages/Voices/components/VoicePills';
import { usePlayerBus, loadAndPlay, play, pause } from '@/store/playerBus';

export interface VariantSwitcherProps {
    profiles: SpeakerProfile[];
    selectedVariantName: string;
    onSelect: (variantName: string) => void;
    onSetDefault: (variantName: string) => void;
    voiceName: string;
}

/** Threshold: <=4 variants renders the horizontal strip, >4 renders the vertical rail. */
const STRIP_THRESHOLD = 4;

function tagsPillsFor(profile: SpeakerProfile): PillSpec[] {
    return (profile.performance_tags ?? [])
        .filter(tag => typeof tag === 'string' && tag.trim())
        .map(tag => ({ label: tag, category: 'tag', key: 'performance_tags' }));
}

// ---------------------------------------------------------------------------
// Shared per-item row
// ---------------------------------------------------------------------------

interface VariantSwitcherItemProps {
    profile: SpeakerProfile;
    isActive: boolean;
    isDefault: boolean;
    isPlaying: boolean;
    orientation: 'horizontal' | 'vertical';
    voiceName: string;
    onActivate: () => void;
    onSetDefault: () => void;
    onTogglePlay: (e: React.MouseEvent) => void;
    registerRef: (el: HTMLButtonElement | null) => void;
}

const VariantSwitcherItem: React.FC<VariantSwitcherItemProps> = ({
    profile,
    isActive,
    isDefault,
    isPlaying,
    orientation,
    voiceName,
    onActivate,
    onSetDefault,
    onTogglePlay,
    registerRef,
}) => {
    const label = profile.variant_name || 'Default';
    const engineSpeed = `${profile.engine ?? 'xtts'} · ${(profile.speed ?? 1).toFixed(1)}x`;
    const pills = tagsPillsFor(profile);

    return (
        // A plain row container: its play, select and default-star buttons
        // are siblings, never nested (#578). A click on the row's own padding
        // still selects it; each button stops propagation so it never
        // double-fires.
        <div
            className={
                'variant-switcher__item' +
                (orientation === 'vertical' ? ' variant-switcher__item--rail' : ' variant-switcher__item--strip') +
                (isActive ? ' variant-switcher__item--active' : '')
            }
            onClick={onActivate}
            style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-2)',
                padding: 'var(--space-2)',
                background: 'none',
                borderRadius: 'var(--radius-md, 8px)',
                border: 'none',
                cursor: 'pointer',
                textAlign: 'left',
                width: orientation === 'vertical' ? '100%' : undefined,
                borderLeft: orientation === 'vertical'
                    ? `3px solid ${isActive ? 'var(--action-primary)' : 'transparent'}`
                    : undefined,
                borderBottom: orientation === 'horizontal'
                    ? `2px solid ${isActive ? 'var(--action-primary)' : 'transparent'}`
                    : undefined,
            }}
        >
            <button
                type="button"
                className="variant-switcher__play"
                // Roving tabindex: only the active row's buttons are Tab stops.
                tabIndex={isActive ? 0 : -1}
                aria-label={isPlaying ? `Pause ${label} preview` : `Play ${label} preview`}
                onClick={onTogglePlay}
                style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    // WCAG 2.5.5 touch-target minimum (was 24px, matches the
                    // catalog-card play-overlay fix's 44px floor).
                    width: 44,
                    height: 44,
                    flexShrink: 0,
                    margin: 0,
                    padding: 0,
                    border: 'none',
                    background: 'none',
                    borderRadius: 'var(--radius-round)',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                }}
            >
                {isPlaying ? <Pause size={14} /> : <Play size={14} />}
            </button>

            <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
                <button
                    type="button"
                    ref={registerRef}
                    className="variant-switcher__select"
                    tabIndex={isActive ? 0 : -1}
                    aria-current={isActive ? 'true' : undefined}
                    onClick={(e) => {
                        e.stopPropagation();
                        onActivate();
                    }}
                    style={{
                        // Reset the global button look so the name and engine
                        // lines render exactly as the plain spans they were.
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'stretch',
                        justifyContent: 'flex-start',
                        gap: 2,
                        minWidth: 0,
                        margin: 0,
                        padding: 0,
                        border: 'none',
                        borderRadius: 0,
                        background: 'none',
                        color: 'inherit',
                        font: 'inherit',
                        letterSpacing: 'inherit',
                        textAlign: 'left',
                        cursor: 'pointer',
                    }}
                >
                    <span className="variant-switcher__name" style={{ fontSize: 'var(--type-body)', fontWeight: 600 }}>
                        {label}
                    </span>
                    {/* Whitespace between flex items is not rendered; it only
                        keeps the accessible name "Calm xtts · 1.0x", not "Calmxtts". */}
                    {' '}
                    <span
                        className="variant-switcher__engine-speed"
                        style={{ fontSize: 'var(--type-micro)', color: 'var(--text-muted)' }}
                    >
                        {engineSpeed}
                    </span>
                </button>
                {/* The tag chips sit outside the select button: their "+N"
                    overflow control is itself a button. */}
                {pills.length > 0 && <VoicePillRow pills={pills} max={2} />}
            </span>

            <button
                type="button"
                // Roving tabindex: only the active row's buttons are Tab stops.
                tabIndex={isActive ? 0 : -1}
                aria-pressed={isDefault}
                aria-label={`Default variant for ${voiceName}`}
                onClick={(e) => {
                    e.stopPropagation();
                    onSetDefault();
                }}
                className="variant-switcher__default-star"
                style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    // WCAG 2.5.5 touch-target minimum (was 24px, matches the
                    // catalog-card play-overlay fix's 44px floor).
                    width: 44,
                    height: 44,
                    flexShrink: 0,
                    padding: 0,
                    border: 'none',
                    background: 'none',
                    cursor: 'pointer',
                    color: isDefault ? 'var(--action-primary)' : 'var(--text-muted)',
                }}
            >
                <BadgeCheck size={14} fill={isDefault ? 'var(--action-primary)' : 'none'} />
            </button>
        </div>
    );
};

// ---------------------------------------------------------------------------
// VariantSwitcher
// ---------------------------------------------------------------------------

export const VariantSwitcher: React.FC<VariantSwitcherProps> = ({
    profiles,
    selectedVariantName,
    onSelect,
    onSetDefault,
    voiceName,
}) => {
    const isStrip = profiles.length <= STRIP_THRESHOLD;
    const orientation: 'horizontal' | 'vertical' = isStrip ? 'horizontal' : 'vertical';

    const [announcement, setAnnouncement] = useState('');
    const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
    const playerBus = usePlayerBus();

    const activeIndex = useMemo(
        () => Math.max(0, profiles.findIndex(p => p.name === selectedVariantName)),
        [profiles, selectedVariantName]
    );

    const activate = useCallback((name: string, focusTrigger: boolean) => {
        onSelect(name);
        const profile = profiles.find(p => p.name === name);
        const label = profile?.variant_name || 'Default';
        setAnnouncement(`${label} selected`);
        if (focusTrigger) itemRefs.current[name]?.focus();
    }, [onSelect, profiles]);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (profiles.length === 0) return;
        const nextKey = orientation === 'vertical' ? 'ArrowDown' : 'ArrowRight';
        const prevKey = orientation === 'vertical' ? 'ArrowUp' : 'ArrowLeft';
        let nextIndex: number | null = null;
        switch (e.key) {
            case nextKey:
                nextIndex = (activeIndex + 1) % profiles.length;
                break;
            case prevKey:
                nextIndex = (activeIndex - 1 + profiles.length) % profiles.length;
                break;
            case 'Home':
                nextIndex = 0;
                break;
            case 'End':
                nextIndex = profiles.length - 1;
                break;
            default:
                return;
        }
        e.preventDefault();
        const next = profiles[nextIndex];
        if (next) activate(next.name, true);
    };

    const handleTogglePlay = useCallback((profile: SpeakerProfile) => (e: React.MouseEvent) => {
        e.stopPropagation();
        if (!profile.preview_url) return;
        const isThisPlaying =
            playerBus.scope === 'preview' &&
            playerBus.audioUrl === profile.preview_url &&
            playerBus.playing;
        if (isThisPlaying) {
            pause();
        } else if (playerBus.scope === 'preview' && playerBus.audioUrl === profile.preview_url) {
            play();
        } else {
            loadAndPlay({
                scope: 'preview',
                title: profile.variant_name || 'Default Variant',
                subtitle: profile.name,
                audioUrl: profile.preview_url,
            });
        }
    }, [playerBus.scope, playerBus.audioUrl, playerBus.playing]);

    return (
        <div
            className={
                'variant-switcher' +
                (isStrip ? ' variant-switcher--strip' : ' variant-switcher--rail')
            }
            data-testid={isStrip ? 'variant-switcher-strip' : 'variant-switcher-rail'}
        >
            <div
                role="group"
                aria-label={`${voiceName} variants`}
                className="variant-switcher__list"
                onKeyDown={handleKeyDown}
                style={{
                    display: 'flex',
                    flexDirection: isStrip ? 'row' : 'column',
                    gap: 'var(--space-1)',
                }}
            >
                {profiles.map(profile => {
                    const isActive = profile.name === selectedVariantName;
                    const isDefault = !!profile.is_variant_default;
                    const isPlaying =
                        playerBus.scope === 'preview' &&
                        playerBus.audioUrl === profile.preview_url &&
                        playerBus.playing;
                    return (
                        <VariantSwitcherItem
                            key={profile.name}
                            profile={profile}
                            isActive={isActive}
                            isDefault={isDefault}
                            isPlaying={isPlaying}
                            orientation={orientation}
                            voiceName={voiceName}
                            // Focus follows the click (the row used to take focus
                            // itself), so arrow keys work straight after it.
                            onActivate={() => activate(profile.name, true)}
                            onSetDefault={() => onSetDefault(profile.name)}
                            onTogglePlay={handleTogglePlay(profile)}
                            registerRef={el => { itemRefs.current[profile.name] = el; }}
                        />
                    );
                })}
            </div>

            {/* sr-only announcement on selection change, mirroring VoiceDetailTabs'
                convention. This is also
                the accessible association between the selection and the panel
                rendered below, so no aria-controls/aria-owns is needed. */}
            <div className="sr-only" role="status" aria-live="polite">
                {announcement}
            </div>
        </div>
    );
};
