/**
 * VariantEditor.test.tsx
 *
 * Regression test: variant rows (play/speed/engine badge/Script/Rebuild)
 * had no visible name/label distinguishing one variant from another when a
 * voice has multiple variants — add the variant's display name to the row.
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SpeakerProfile } from '@/types';

vi.mock('@/hooks/useVariantActions', () => ({
    useVariantActions: vi.fn().mockReturnValue({
        localSpeed: null,
        setLocalSpeed: vi.fn(),
        isPlaying: false,
        playingSample: null,
        setCacheBuster: vi.fn(),
        handlePlayClick: vi.fn(),
        handleGeneratePreview: vi.fn(),
        handlePlaySample: vi.fn(),
        handleSpeedChange: vi.fn(),
        handleDeleteSample: vi.fn(),
        uploadFiles: vi.fn(),
    }),
}));

// Mock ActionMenu so we can assert on `items` without portal/DOM complexity
// (same pattern as ProjectCard.test.tsx / VoiceCatalogCard.test.tsx).
vi.mock('@/components/ui/ActionMenu', () => ({
    ActionMenu: ({ items }: { items?: Array<{ label?: string; onClick?: () => void; isDestructive?: boolean; isDivider?: boolean; disabled?: boolean }> }) => (
        <div data-testid="action-menu">
            {items?.map((item, i) => (
                item.isDivider ? null : (
                    <button
                        key={i}
                        data-testid={`menu-item-${item.label}`}
                        onClick={item.onClick}
                        disabled={item.disabled}
                        data-destructive={item.isDestructive ? 'true' : undefined}
                    >
                        {item.label}
                    </button>
                )
            ))}
        </div>
    ),
}));

// framer-motion's real useReducedMotion() lazily initializes a module-level
// singleton (motion-dom's `prefersReducedMotion`) from `window.matchMedia` on
// first call and never re-reads it — so stubbing `window.matchMedia` per test
// (as PlayerBar.test.tsx does for its own single fixed value) can't drive a
// per-test true/false toggle here. Instead we mock `useReducedMotion` directly
// (a third-party hook — outside the VariantEditor unit under test per R2) so
// each test can control it independently. `motion.div` is stubbed only as a
// thin prop-capturing pass-through (no animation logic reimplemented) so the
// actual `animate`/`transition` values VariantEditor computes and passes down
// are directly inspectable.
vi.mock('framer-motion', async (importOriginal) => {
    const actual = await importOriginal<typeof import('framer-motion')>();
    return {
        ...actual,
        useReducedMotion: vi.fn(),
        motion: {
            ...actual.motion,
            div: ({ layoutId: _layoutId, animate, transition, ...rest }: any) => (
                <div
                    data-testid="play-pulse-probe"
                    data-animate={JSON.stringify(animate)}
                    data-transition={JSON.stringify(transition)}
                    {...rest}
                />
            ),
        },
    };
});

vi.mock('@/pages/Voices/components/StockVoicePicker', () => ({
    StockVoicePicker: ({ engineId, value, onChange }: any) => (
        <div data-testid="stock-voice-picker" data-engine={engineId} data-value={value}>
            <button onClick={() => onChange('picked-voice')}>pick</button>
        </div>
    ),
}));

import { VariantEditor } from '@/pages/Voices/components/VariantEditor';
import { useVariantActions } from '@/hooks/useVariantActions';
import { useReducedMotion } from 'framer-motion';

const softProfile: SpeakerProfile = {
    name: 'Aria Nova - Soft',
    speaker_id: 'sp-1',
    variant_name: 'Soft',
    engine: 'xtts',
    is_default: false,
    is_ready: true,
    has_latent: true,
    wav_count: 2,
    is_rebuild_required: false,
    rebuild_reasons: [],
    preview_url: '/preview.mp3',
    speed: 1.0,
    samples: ['1.wav'],
} as SpeakerProfile;

describe('VariantEditor', () => {
    const baseProps = {
        isTesting: false,
        onTest: vi.fn(),
        onDeleteVariant: vi.fn(),
        onMoveVariant: vi.fn(),
        onRefresh: vi.fn(),
        onBuildNow: vi.fn().mockResolvedValue(true),
        requestConfirm: vi.fn(),
        voiceName: 'Aria Nova',
        buildingProfiles: {},
        engines: [],
    };

    describe('play button accessible name (#321)', () => {
        it('names the play button after the variant, not only a title tooltip', () => {
            vi.mocked(useReducedMotion).mockReturnValue(false);
            render(<VariantEditor {...baseProps} profile={softProfile} />);
            expect(screen.getByRole('button', { name: 'Play Soft sample' })).toBeInTheDocument();
        });

        it('names it Generate when the variant has no preview yet', () => {
            vi.mocked(useReducedMotion).mockReturnValue(false);
            render(<VariantEditor {...baseProps} profile={{ ...softProfile, preview_url: null }} />);
            expect(screen.getByRole('button', { name: 'Generate Soft sample' })).toBeInTheDocument();
        });
    });

    describe('play-pulse reduced-motion guard (DC-004)', () => {
        it('animates the play-pulse when the user has no motion preference', () => {
            vi.mocked(useReducedMotion).mockReturnValue(false);
            vi.mocked(useVariantActions).mockReturnValueOnce({
                localSpeed: null,
                setLocalSpeed: vi.fn(),
                isPlaying: true,
                playingSample: null,
                setCacheBuster: vi.fn(),
                handlePlayClick: vi.fn(),
                handleGeneratePreview: vi.fn(),
                handlePlaySample: vi.fn(),
                handleSpeedChange: vi.fn(),
                handleDeleteSample: vi.fn(),
                uploadFiles: vi.fn(),
            } as ReturnType<typeof useVariantActions>);

            render(<VariantEditor {...baseProps} profile={softProfile} />);
            const pulse = screen.getByTestId('play-pulse-probe');
            expect(JSON.parse(pulse.dataset.animate!)).toEqual({ scale: [1, 1.2, 1], opacity: [0.3, 0, 0.3] });
            expect(JSON.parse(pulse.dataset.transition!)).toEqual({ duration: 2, repeat: null });
        });

        it('disables the play-pulse animation when the user prefers reduced motion', () => {
            vi.mocked(useReducedMotion).mockReturnValue(true);
            vi.mocked(useVariantActions).mockReturnValueOnce({
                localSpeed: null,
                setLocalSpeed: vi.fn(),
                isPlaying: true,
                playingSample: null,
                setCacheBuster: vi.fn(),
                handlePlayClick: vi.fn(),
                handleGeneratePreview: vi.fn(),
                handlePlaySample: vi.fn(),
                handleSpeedChange: vi.fn(),
                handleDeleteSample: vi.fn(),
                uploadFiles: vi.fn(),
            } as ReturnType<typeof useVariantActions>);

            render(<VariantEditor {...baseProps} profile={softProfile} />);
            const pulse = screen.getByTestId('play-pulse-probe');
            expect(JSON.parse(pulse.dataset.animate!)).toEqual({});
            expect(JSON.parse(pulse.dataset.transition!)).toEqual({ duration: 0 });
        });
    });

    describe('performance_tags', () => {
        beforeEach(() => {
            vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
        });

        it('adding a tag calls the settings-write API with the updated array, then onRefresh', async () => {
            const onRefresh = vi.fn();
            const taggedProfile = { ...softProfile, performance_tags: ['sad'] };
            render(<VariantEditor {...baseProps} onRefresh={onRefresh} profile={taggedProfile} />);

            fireEvent.click(screen.getByLabelText('Add tag'));
            const input = await screen.findByLabelText('Search tag');
            fireEvent.change(input, { target: { value: 'happy' } });
            fireEvent.keyDown(input, { key: 'Enter' });

            expect(fetch).toHaveBeenCalledWith(
                `/api/speaker-profiles/${encodeURIComponent(taggedProfile.name)}/settings`,
                expect.objectContaining({
                    method: 'POST',
                    body: JSON.stringify({ performance_tags: ['sad', 'happy'] }),
                })
            );
            await vi.waitFor(() => expect(onRefresh).toHaveBeenCalled());
        });

        it('removing a tag calls the settings-write API with the shorter array, then onRefresh', async () => {
            const onRefresh = vi.fn();
            const taggedProfile = { ...softProfile, performance_tags: ['sad', 'slow'] };
            render(<VariantEditor {...baseProps} onRefresh={onRefresh} profile={taggedProfile} />);

            fireEvent.click(screen.getByRole('button', { name: /remove sad/i }));

            expect(fetch).toHaveBeenCalledWith(
                `/api/speaker-profiles/${encodeURIComponent(taggedProfile.name)}/settings`,
                expect.objectContaining({
                    method: 'POST',
                    body: JSON.stringify({ performance_tags: ['slow'] }),
                })
            );
            await vi.waitFor(() => expect(onRefresh).toHaveBeenCalled());
        });

        it('aggregates sibling variants\' tags plus the starter vocabulary into suggestions', async () => {
            const taggedProfile = { ...softProfile, performance_tags: [] };
            render(<VariantEditor {...baseProps} profile={taggedProfile} tagSuggestions={['gravelly']} />);

            fireEvent.click(screen.getByLabelText('Add tag'));
            const input = await screen.findByLabelText('Search tag');
            fireEvent.change(input, { target: { value: 'grav' } });
            expect(await screen.findByText('gravelly')).toBeInTheDocument();

            fireEvent.change(input, { target: { value: 'calm' } });
            expect(await screen.findByText('calm')).toBeInTheDocument();
        });
    });

    // Per-variant performance qualities (owner-requested, 2026-07-16):
    // tone/timbre/pace moved off voice-level VoiceAttributes since they
    // describe how THIS recording performs -- same settings-write pattern
    // as performance_tags, one key at a time.
    describe('tone/timbre/pace', () => {
        beforeEach(() => {
            vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
        });

        it('adding a tone calls the settings-write API with just the tone key, then onRefresh', async () => {
            const onRefresh = vi.fn();
            const profile = { ...softProfile, tone: ['warm'] };
            render(<VariantEditor {...baseProps} onRefresh={onRefresh} profile={profile} />);

            fireEvent.click(screen.getByLabelText('Add tone'));
            const input = await screen.findByLabelText('Search tone');
            fireEvent.change(input, { target: { value: 'calm' } });
            fireEvent.keyDown(input, { key: 'Enter' });

            expect(fetch).toHaveBeenCalledWith(
                `/api/speaker-profiles/${encodeURIComponent(profile.name)}/settings`,
                expect.objectContaining({
                    method: 'POST',
                    body: JSON.stringify({ tone: ['warm', 'calm'] }),
                })
            );
            await vi.waitFor(() => expect(onRefresh).toHaveBeenCalled());
        });
    });

    describe('ActionMenu chrome demotion (task 009)', () => {
        it('clicking Script toggles the in-place Script/engine-config panel open and closed (task 009: no more onEditTestText tab-switch)', async () => {
            render(<VariantEditor {...baseProps} profile={softProfile} />);
            expect(screen.queryByText('PREVIEW TEXT SCRIPT')).not.toBeInTheDocument();

            fireEvent.click(screen.getByTestId('menu-item-Script'));
            expect(await screen.findByText('PREVIEW TEXT SCRIPT')).toBeInTheDocument();

            fireEvent.click(screen.getByTestId('menu-item-Script'));
            expect(screen.queryByText('PREVIEW TEXT SCRIPT')).not.toBeInTheDocument();
        });

        it('clicking Record samples toggles the in-place record-mode capture UI', async () => {
            render(<VariantEditor {...baseProps} profile={softProfile} />);
            expect(screen.queryByText(/skip/i)).not.toBeInTheDocument();

            fireEvent.click(screen.getByTestId('menu-item-Record samples'));
            expect(await screen.findByRole('button', { name: /skip/i })).toBeInTheDocument();

            fireEvent.click(screen.getByTestId('menu-item-Record samples'));
            expect(screen.queryByRole('button', { name: /skip/i })).not.toBeInTheDocument();
        });

        it('the mic button next to the samples upload "+" also toggles record-mode (owner-requested, 2026-07-16)', async () => {
            render(<VariantEditor {...baseProps} profile={softProfile} />);
            expect(screen.queryByText(/skip/i)).not.toBeInTheDocument();

            fireEvent.click(screen.getByRole('button', { name: 'Record a sample' }));
            expect(await screen.findByRole('button', { name: /skip/i })).toBeInTheDocument();

            fireEvent.click(screen.getByRole('button', { name: 'Record a sample' }));
            expect(screen.queryByRole('button', { name: /skip/i })).not.toBeInTheDocument();
        });

        it('clicking Move Variant calls onMoveVariant with the profile', () => {
            const onMoveVariant = vi.fn();
            render(<VariantEditor {...baseProps} onMoveVariant={onMoveVariant} profile={softProfile} />);
            fireEvent.click(screen.getByTestId('menu-item-Move Variant'));
            expect(onMoveVariant).toHaveBeenCalledWith(softProfile);
        });

        it('clicking Delete Variant calls onDeleteVariant at once, with no confirm (the delete is undoable)', () => {
            const onDeleteVariant = vi.fn();
            const requestConfirm = vi.fn();
            render(
                <VariantEditor
                    {...baseProps}
                    onDeleteVariant={onDeleteVariant}
                    requestConfirm={requestConfirm}
                    profile={softProfile}
                />
            );
            fireEvent.click(screen.getByTestId('menu-item-Delete Variant'));
            expect(requestConfirm).not.toHaveBeenCalled();
            expect(onDeleteVariant).toHaveBeenCalledWith(softProfile.name);
        });

        it('clicking Rebuild calls onBuildNow for this profile', () => {
            const onBuildNow = vi.fn().mockResolvedValue(true);
            render(<VariantEditor {...baseProps} onBuildNow={onBuildNow} profile={softProfile} />);
            fireEvent.click(screen.getByTestId('menu-item-Rebuild'));
            expect(onBuildNow).toHaveBeenCalledWith(softProfile.name, [], softProfile.speaker_id, softProfile.variant_name);
        });
    });

    // Variant renaming reachability (INV-VC-2): the "VARIANT NAME" field the
    // retired TestTab used to host must still be reachable from the Script panel,
    // and changing it must hit the same rename endpoints TestTab used — /rename
    // for a non-default variant (whose label lives in the profile name) and
    // /variant-name for the default variant (whose label is a stored setting).
    describe('variant renaming (INV-VC-2)', () => {
        beforeEach(() => {
            vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
        });

        const openScriptPanel = () => fireEvent.click(screen.getByTestId('menu-item-Script'));

        it('renaming a NON-default variant saves via /rename with the composed full name, then onRefresh', async () => {
            const onRefresh = vi.fn();
            render(<VariantEditor {...baseProps} onRefresh={onRefresh} profile={softProfile} />);
            openScriptPanel();

            fireEvent.change(screen.getByPlaceholderText('Variant name'), { target: { value: 'Whisper' } });
            fireEvent.click(await screen.findByRole('button', { name: 'Save Script' }));

            await vi.waitFor(() =>
                expect(fetch).toHaveBeenCalledWith(
                    `/api/speaker-profiles/${encodeURIComponent(softProfile.name)}/rename`,
                    expect.objectContaining({ method: 'POST' })
                )
            );
            const renameCall = (fetch as any).mock.calls.find((c: any[]) => String(c[0]).endsWith('/rename'));
            expect((renameCall[1].body as URLSearchParams).get('new_name')).toBe('Aria Nova - Whisper');
            await vi.waitFor(() => expect(onRefresh).toHaveBeenCalled());
        });

        it('renaming the DEFAULT variant saves via /variant-name (not /rename)', async () => {
            const defaultProfile = {
                ...softProfile,
                name: 'Aria Nova',
                variant_name: 'Default',
                is_default: true,
            } as SpeakerProfile;
            render(<VariantEditor {...baseProps} profile={defaultProfile} />);
            openScriptPanel();

            fireEvent.change(screen.getByPlaceholderText('Variant name'), { target: { value: 'Narration' } });
            fireEvent.click(await screen.findByRole('button', { name: 'Save Script' }));

            await vi.waitFor(() =>
                expect(fetch).toHaveBeenCalledWith(
                    `/api/speaker-profiles/${encodeURIComponent(defaultProfile.name)}/variant-name`,
                    expect.objectContaining({ method: 'POST' })
                )
            );
            const calls = (fetch as any).mock.calls.map((c: any[]) => String(c[0]));
            expect(calls.some((u: string) => u.endsWith('/rename'))).toBe(false);
        });

        it('does not call a rename endpoint when the variant name is unchanged', async () => {
            render(<VariantEditor {...baseProps} profile={softProfile} />);
            openScriptPanel();

            fireEvent.click(screen.getByRole('button', { name: 'Save Script' }));

            await vi.waitFor(() =>
                expect(fetch).toHaveBeenCalledWith(
                    `/api/speaker-profiles/${encodeURIComponent(softProfile.name)}/settings`,
                    expect.objectContaining({ method: 'POST' })
                )
            );
            const calls = (fetch as any).mock.calls.map((c: any[]) => String(c[0]));
            expect(calls.some((u: string) => u.endsWith('/rename') || u.endsWith('/variant-name'))).toBe(false);
        });
    });

    describe('stock voice engine', () => {
        const stockEngine = { engine_id: 'elevenlabs', display_name: 'ElevenLabs', enabled: true, status: 'ready', cloud: true, behavior: { features: ['stock_voices'] } } as any;
        const stockProfile = { ...softProfile, engine: 'elevenlabs' } as SpeakerProfile;

        beforeEach(() => {
            vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
        });

        it('shows the picker without opening Script and hides the Samples/Build stepper', () => {
            render(<VariantEditor {...baseProps} profile={stockProfile} engines={[stockEngine]} showControlsInline />);
            expect(screen.getByTestId('stock-voice-picker')).toHaveAttribute('data-engine', 'elevenlabs');
            expect(screen.queryByText(/^Samples$|Reference Samples/)).not.toBeInTheDocument();
            expect(screen.queryByText(/^Build$/)).not.toBeInTheDocument();
        });

        it('saves the picked voice through voice-asset-id then refreshes', async () => {
            const onRefresh = vi.fn();
            render(<VariantEditor {...baseProps} onRefresh={onRefresh} profile={stockProfile} engines={[stockEngine]} showControlsInline />);
            fireEvent.click(screen.getByText('pick'));
            fireEvent.click(await screen.findByRole('button', { name: 'Save voice' }));
            const [url, init] = vi.mocked(fetch).mock.calls.find(([u]) => String(u).endsWith('/voice-asset-id')) as [string, any];
            expect(url).toBe(`/api/speaker-profiles/${encodeURIComponent(stockProfile.name)}/voice-asset-id`);
            expect(String(init.body)).toBe('voice_id=picked-voice');
            await vi.waitFor(() => expect(onRefresh).toHaveBeenCalled());
        });
    });
});
