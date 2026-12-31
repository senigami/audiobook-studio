/**
 * VariantSwitcher.test.tsx — voice-variant-tagging-and-ia task 008
 * (ARIA re-model: design-critique follow-up, 2026-07-15)
 *
 * Covers: count-based strip/rail conditional, selection vs. default-star
 * independence (INV-DEFAULT-1), default-star reflecting `is_variant_default`
 * (task 005), roving-tabindex keyboard nav in both orientations, and
 * performance-tag chip capping (via `VoicePillRow`'s existing `max` prop).
 *
 * Re-model coverage: each row holds sibling play, select and default-star
 * buttons, none nested in another (#578; the earlier listbox/option model
 * nested the play and star buttons inside the option). Roving tabindex
 * governs all of a row's buttons so an inactive row contributes zero Tab
 * stops.
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SpeakerProfile } from '@/types';

// Mock the playerBus boundary (audio owner) — same shape as VersionAbPanel.test.tsx /
// VoiceCatalogCard.test.tsx.
vi.mock('@/store/playerBus', () => ({
    usePlayerBus: vi.fn(() => ({ scope: null, audioUrl: null, playing: false })),
    loadAndPlay: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
}));

import { usePlayerBus } from '@/store/playerBus';
import { VariantSwitcher } from '@/pages/Voices/components/VariantSwitcher';

function makeProfile(overrides: Partial<SpeakerProfile>): SpeakerProfile {
    return {
        name: overrides.variant_name ? `Aria Nova - ${overrides.variant_name}` : 'Aria Nova',
        speaker_id: 'sp-1',
        variant_name: null,
        engine: 'xtts',
        is_default: false,
        wav_count: 1,
        speed: 1.0,
        preview_url: null,
        ...overrides,
    } as SpeakerProfile;
}

describe('VariantSwitcher', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (usePlayerBus as ReturnType<typeof vi.fn>).mockReturnValue({ scope: null, audioUrl: null, playing: false });
    });

    it('clicking a non-selected item calls onSelect with that variant name', () => {
        const profiles = [
            makeProfile({ variant_name: 'Calm' }),
            makeProfile({ variant_name: 'Angry' }),
        ];
        const onSelect = vi.fn();
        render(
            <VariantSwitcher
                profiles={profiles}
                selectedVariantName={profiles[0].name}
                onSelect={onSelect}
                onSetDefault={vi.fn()}
                voiceName="Aria Nova"
            />
        );
        fireEvent.click(screen.getByRole('button', { name: /^Angry/ }));
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect).toHaveBeenCalledWith(profiles[1].name);
    });

    it('clicking the default-star calls onSetDefault and does NOT also call onSelect', () => {
        const profiles = [
            makeProfile({ variant_name: 'Calm' }),
            makeProfile({ variant_name: 'Angry' }),
        ];
        const onSelect = vi.fn();
        const onSetDefault = vi.fn();
        render(
            <VariantSwitcher
                profiles={profiles}
                selectedVariantName={profiles[0].name}
                onSelect={onSelect}
                onSetDefault={onSetDefault}
                voiceName="Aria Nova"
            />
        );
        const stars = screen.getAllByRole('button', { name: 'Default variant for Aria Nova' });
        fireEvent.click(stars[1]);
        expect(onSetDefault).toHaveBeenCalledWith(profiles[1].name);
        expect(onSelect).not.toHaveBeenCalled();
    });

    it("the star's filled/outline state matches is_variant_default", () => {
        const profiles = [
            makeProfile({ variant_name: 'Calm', is_variant_default: true }),
            makeProfile({ variant_name: 'Angry', is_variant_default: false }),
        ];
        render(
            <VariantSwitcher
                profiles={profiles}
                selectedVariantName={profiles[0].name}
                onSelect={vi.fn()}
                onSetDefault={vi.fn()}
                voiceName="Aria Nova"
            />
        );
        const stars = screen.getAllByRole('button', { name: 'Default variant for Aria Nova' });
        expect(stars[0]).toHaveAttribute('aria-pressed', 'true');
        expect(stars[1]).toHaveAttribute('aria-pressed', 'false');
    });

    it('ArrowRight moves the roving tabindex/selection in strip (horizontal) mode', () => {
        const profiles = [
            makeProfile({ variant_name: 'Calm' }),
            makeProfile({ variant_name: 'Angry' }),
        ];
        const onSelect = vi.fn();
        render(
            <VariantSwitcher
                profiles={profiles}
                selectedVariantName={profiles[0].name}
                onSelect={onSelect}
                onSetDefault={vi.fn()}
                voiceName="Aria Nova"
            />
        );
        const calm = screen.getByRole('button', { name: /^Calm/ });
        calm.focus();
        fireEvent.keyDown(calm, { key: 'ArrowRight' });
        expect(onSelect).toHaveBeenCalledWith(profiles[1].name);
    });

    it('ArrowDown moves the roving tabindex/selection in rail (vertical) mode', () => {
        const profiles = ['A', 'B', 'C', 'D', 'E'].map(n => makeProfile({ variant_name: n }));
        const onSelect = vi.fn();
        render(
            <VariantSwitcher
                profiles={profiles}
                selectedVariantName={profiles[0].name}
                onSelect={onSelect}
                onSetDefault={vi.fn()}
                voiceName="Aria Nova"
            />
        );
        const first = screen.getByRole('button', { name: /^A\b/ });
        first.focus();
        fireEvent.keyDown(first, { key: 'ArrowDown' });
        expect(onSelect).toHaveBeenCalledWith(profiles[1].name);

        // ArrowRight/ArrowLeft must NOT navigate in rail (vertical) mode.
        onSelect.mockClear();
        fireEvent.keyDown(first, { key: 'ArrowRight' });
        expect(onSelect).not.toHaveBeenCalled();
    });

    // -----------------------------------------------------------------------
    // ARIA re-model (design-critique follow-up, 2026-07-15)
    // -----------------------------------------------------------------------

    it('does not fabricate aria-controls pointing at a nonexistent panel', () => {
        const profiles = [makeProfile({ variant_name: 'Calm' })];
        render(
            <VariantSwitcher
                profiles={profiles}
                selectedVariantName={profiles[0].name}
                onSelect={vi.fn()}
                onSetDefault={vi.fn()}
                voiceName="Aria Nova"
            />
        );
        expect(screen.getByRole('button', { name: /^Calm/ })).not.toHaveAttribute('aria-controls');
    });

    it('only the active row\'s buttons are Tab stops', () => {
        // Regression for A11Y-2: previously the nested play/default-star
        // controls were always tabIndex=0 regardless of row state, so an
        // inactive row (even one that sorts before the active row in DOM)
        // would still produce reachable Tab stops before the active row.
        const profiles = [
            makeProfile({ variant_name: 'Calm' }),
            makeProfile({ variant_name: 'Angry' }), // active — sorts second
        ];
        render(
            <>
                <button type="button">before</button>
                <VariantSwitcher
                    profiles={profiles}
                    selectedVariantName={profiles[1].name}
                    onSelect={vi.fn()}
                    onSetDefault={vi.fn()}
                    voiceName="Aria Nova"
                />
            </>
        );
        const inactiveSelect = screen.getByRole('button', { name: /^Calm/ });
        const activeSelect = screen.getByRole('button', { name: /^Angry/ });

        expect(inactiveSelect).toHaveAttribute('tabIndex', '-1');
        expect(activeSelect).toHaveAttribute('tabIndex', '0');
        expect(activeSelect).toHaveAttribute('aria-current', 'true');
        expect(inactiveSelect).not.toHaveAttribute('aria-current');

        // The inactive row's nested play/star controls must not be Tab
        // stops either — only the active row's own controls should be.
        const inactivePlay = screen.getByRole('button', { name: /Play Calm preview/ });
        const activePlay = screen.getByRole('button', { name: /Play Angry preview/ });
        expect(inactivePlay).toHaveAttribute('tabIndex', '-1');
        expect(activePlay).toHaveAttribute('tabIndex', '0');
    });

    it('Arrow keys move the roving selection without leaving the row\'s own play/star buttons reachable via Tab', () => {
        const profiles = [
            makeProfile({ variant_name: 'Calm' }),
            makeProfile({ variant_name: 'Angry' }),
        ];
        const { rerender } = render(
            <VariantSwitcher
                profiles={profiles}
                selectedVariantName={profiles[0].name}
                onSelect={vi.fn()}
                onSetDefault={vi.fn()}
                voiceName="Aria Nova"
            />
        );

        // Before moving: row 0 (Calm) is active, so only its nested controls
        // are Tab-reachable.
        expect(screen.getByRole('button', { name: /Play Calm preview/ })).toHaveAttribute('tabIndex', '0');
        expect(screen.getByRole('button', { name: /Play Angry preview/ })).toHaveAttribute('tabIndex', '-1');
        expect(screen.getAllByRole('button', { name: 'Default variant for Aria Nova' })[0]).toHaveAttribute('tabIndex', '0');
        expect(screen.getAllByRole('button', { name: 'Default variant for Aria Nova' })[1]).toHaveAttribute('tabIndex', '-1');

        // Simulate the selection changing (as the parent would after
        // onSelect fires from an Arrow keydown) and confirm the roving
        // group hands off Tab-reachability to the newly-active row.
        rerender(
            <VariantSwitcher
                profiles={profiles}
                selectedVariantName={profiles[1].name}
                onSelect={vi.fn()}
                onSetDefault={vi.fn()}
                voiceName="Aria Nova"
            />
        );

        expect(screen.getByRole('button', { name: /Play Calm preview/ })).toHaveAttribute('tabIndex', '-1');
        expect(screen.getByRole('button', { name: /Play Angry preview/ })).toHaveAttribute('tabIndex', '0');
    });

    it('sizes the play and default-star controls to at least 44px (was 24px)', () => {
        const profiles = [makeProfile({ variant_name: 'Calm' })];
        render(
            <VariantSwitcher
                profiles={profiles}
                selectedVariantName={profiles[0].name}
                onSelect={vi.fn()}
                onSetDefault={vi.fn()}
                voiceName="Aria Nova"
            />
        );
        const playButton = screen.getByRole('button', { name: /Play Calm preview/ });
        const starButton = screen.getByRole('button', { name: 'Default variant for Aria Nova' });
        expect(playButton.style.width).toBe('44px');
        expect(playButton.style.height).toBe('44px');
        expect(starButton.style.width).toBe('44px');
        expect(starButton.style.height).toBe('44px');
    });

    it('no interactive element sits inside another (#578)', () => {
        // Three tags so the chip row renders its own "+1" overflow button too.
        const profiles = [
            makeProfile({ variant_name: 'Calm', performance_tags: ['soft', 'slow', 'warm'] }),
            makeProfile({ variant_name: 'Angry' }),
        ];
        const { container } = render(
            <VariantSwitcher
                profiles={profiles}
                selectedVariantName={profiles[0].name}
                onSelect={vi.fn()}
                onSetDefault={vi.fn()}
                voiceName="Aria Nova"
            />
        );
        const interactive = 'button, a[href], input, select, textarea, [tabindex], [role="button"], [role="option"]';
        const controls = Array.from(container.querySelectorAll(interactive));
        expect(controls.length).toBeGreaterThan(0);
        expect(screen.getByRole('button', { name: 'Show 1 more attributes' })).toBeInTheDocument();
        for (const el of controls) {
            expect(el.parentElement?.closest(interactive)).toBeNull();
        }
    });

    it('clicking a row outside its buttons still selects it', () => {
        const profiles = [
            makeProfile({ variant_name: 'Calm' }),
            makeProfile({ variant_name: 'Angry' }),
        ];
        const onSelect = vi.fn();
        render(
            <VariantSwitcher
                profiles={profiles}
                selectedVariantName={profiles[0].name}
                onSelect={onSelect}
                onSetDefault={vi.fn()}
                voiceName="Aria Nova"
            />
        );
        const row = screen.getByRole('button', { name: /^Angry/ }).closest('.variant-switcher__item')!;
        fireEvent.click(row);
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect).toHaveBeenCalledWith(profiles[1].name);
    });

    it('arrow keys, Home and End move focus to the newly selected row\'s select button', () => {
        const profiles = ['A', 'B', 'C'].map(n => makeProfile({ variant_name: n }));
        render(
            <VariantSwitcher
                profiles={profiles}
                selectedVariantName={profiles[0].name}
                onSelect={vi.fn()}
                onSetDefault={vi.fn()}
                voiceName="Aria Nova"
            />
        );
        const select = (n: string) => screen.getByRole('button', { name: new RegExp(`^${n}\\b`) });
        select('A').focus();
        fireEvent.keyDown(select('A'), { key: 'ArrowRight' });
        expect(document.activeElement).toBe(select('B'));
        fireEvent.keyDown(select('B'), { key: 'End' });
        expect(document.activeElement).toBe(select('C'));
        fireEvent.keyDown(select('C'), { key: 'Home' });
        expect(document.activeElement).toBe(select('A'));
    });

    it('a mouse click on a row moves focus to its select button', () => {
        const profiles = [
            makeProfile({ variant_name: 'Calm' }),
            makeProfile({ variant_name: 'Angry' }),
        ];
        render(
            <VariantSwitcher
                profiles={profiles}
                selectedVariantName={profiles[0].name}
                onSelect={vi.fn()}
                onSetDefault={vi.fn()}
                voiceName="Aria Nova"
            />
        );
        const angry = screen.getByRole('button', { name: /^Angry/ });
        fireEvent.click(angry.closest('.variant-switcher__item')!);
        expect(document.activeElement).toBe(angry);
    });
});
