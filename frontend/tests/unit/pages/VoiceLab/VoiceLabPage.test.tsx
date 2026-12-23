/**
 * VoiceLabPage.test.tsx — R5-T5
 *
 * Tests:
 * - Route renders for a fixture voice (stepper, name, back link)
 * - Stepper marks the correct phase from fixture profiles
 * - Unknown id redirects to /voices
 * - Overview disclosure renders metadata fields inline, no edit-metadata modal
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import React, { Suspense } from 'react';
import { VoiceLabPage } from '@/pages/VoiceLab/VoiceLabPage';
import type { SpeakerProfile, TtsEngine, VoiceMetadata } from '@/types';

// ---------------------------------------------------------------------------
// Mock api.listVoicesWithMetadata so we don't need a server
// ---------------------------------------------------------------------------
vi.mock('@/api', () => ({
    api: {
        listVoicesWithMetadata: vi.fn(),
        exportVoiceBundleUrl: vi.fn().mockReturnValue('/api/voices/test/bundle/download'),
        uploadHfVoice: vi.fn(),
        patchVoiceMetadata: vi.fn(),
    },
}));

import { api } from '@/api';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const VOICE_ID = 'voice-abc-123';

const mockMetadata: VoiceMetadata = {
    id: VOICE_ID,
    name: 'Aria Nova',
    description: 'A warm, expressive narrator voice.',
    attributes: { class: 'human', gender: 'feminine', age: 'adult' },
    is_untagged: false,
};

const mockReadyProfile: SpeakerProfile = {
    name: 'Aria Nova/Default',
    speaker_id: VOICE_ID,
    variant_name: 'Default',
    engine: 'xtts',
    is_default: true,
    is_ready: true,
    has_latent: true,
    wav_count: 3,
    is_rebuild_required: false,
    rebuild_reasons: [],
    preview_url: '/api/voices/Aria%20Nova/preview.mp3',
    speed: 1.0,
    samples: [],
    samples_detailed: [],
    reference_sample: null,
    voice_asset_id: null,
    test_text: '',
    settings: {},
};

const mockEngines: TtsEngine[] = [
    {
        engine_id: 'xtts',
        display_name: 'XTTS v2',
        status: 'ready',
        verified: true,
        enabled: true,
        version: '2.0',
        local: true,
        cloud: false,
        network: false,
        languages: ['en'],
        capabilities: ['voice_build'],
        resource: {},
        author: 'coqui',
        homepage: '',
        settings_schema: {},
    },
];

// ---------------------------------------------------------------------------
// Helper: render at a given path
// ---------------------------------------------------------------------------

function HandedOver() {
    const location = useLocation();
    const handed = (location.state as { deleteVoice?: unknown } | null)?.deleteVoice;
    return (
        <div data-testid="voices-page">
            Voices page
            <span data-testid="handed-over">{handed ? JSON.stringify(handed) : ''}</span>
        </div>
    );
}

function renderAtPath(
    path: string,
    id: string = VOICE_ID,
    metadataList: VoiceMetadata[] = [mockMetadata],
    profiles: SpeakerProfile[] = [mockReadyProfile],
) {
    (api.listVoicesWithMetadata as ReturnType<typeof vi.fn>).mockResolvedValue(metadataList);

    return render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path="/voices" element={<HandedOver />} />
                <Route
                    path="/voices/:id"
                    element={
                        <Suspense fallback={<div>Loading</div>}>
                            <VoiceLabPage
                                speakerProfiles={profiles}
                                engines={mockEngines}
                                jobs={{}}
                                testProgress={{}}
                                onRefresh={vi.fn()}
                            />
                        </Suspense>
                    }
                />
            </Routes>
        </MemoryRouter>
    );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('VoiceLabPage', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('navigates to /voices when the back button is clicked', async () => {
        const user = userEvent.setup();
        renderAtPath(`/voices/${VOICE_ID}`);

        const back = await screen.findByRole('button', { name: /voices/i });
        await user.click(back);

        await waitFor(() => {
            expect(screen.getByTestId('voices-page')).toBeInTheDocument();
        });
    });

    it('redirects to /voices for an unknown voice id', async () => {
        (api.listVoicesWithMetadata as ReturnType<typeof vi.fn>).mockResolvedValue([mockMetadata]);

        render(
            <MemoryRouter initialEntries={['/voices/does-not-exist']}>
                <Routes>
                    <Route path="/voices" element={<div data-testid="voices-page">Voices page</div>} />
                    <Route
                        path="/voices/:id"
                        element={
                            <Suspense fallback={<div>Loading</div>}>
                                <VoiceLabPage
                                    speakerProfiles={[mockReadyProfile]}
                                    engines={mockEngines}
                                    jobs={{}}
                                    testProgress={{}}
                                    onRefresh={vi.fn()}
                                />
                            </Suspense>
                        }
                    />
                </Routes>
            </MemoryRouter>
        );

        await waitFor(() => {
            expect(screen.getByTestId('voices-page')).toBeInTheDocument();
        });
    });

    it('enables Save once async metadata loads with complete required attributes (user-reported: Save appeared permanently unavailable)', async () => {
        // Regression test: OverviewTab used to seed its local attrs/description
        // state once at mount, then only re-sync via an effect keyed on
        // `voice?.id`. Since VoiceLabPage's fallback voice object
        // (`{ id, name: id, is_untagged: true }`, rendered before
        // listVoicesWithMetadata resolves) shares the same `id` as the real
        // metadata once it loads, that effect never re-fired -- attrs stayed
        // stuck at `{}` forever, permanently disabling Save via
        // requiredMissing even though mockMetadata below has class/gender/age
        // all set. This must fail on the pre-fix code (Save stays disabled)
        // and pass now that OverviewTab remounts on the loading->loaded
        // transition (VoiceLabPage.tsx's key={metadata ? ... : ...}).
        (api.patchVoiceMetadata as ReturnType<typeof vi.fn>).mockResolvedValue({ ...mockMetadata });
        renderAtPath(`/voices/${VOICE_ID}`);

        await waitFor(() => {
            expect(screen.getByText('Aria Nova')).toBeInTheDocument();
        });

        // Save is disabled with nothing to save (dirty-state tracking,
        // owner-requested 2026-07-16) -- make an edit so it's re-enabled by
        // the requiredMissing fix under test, not permanently disabled.
        const user = userEvent.setup();
        await user.type(screen.getByLabelText(/description/i), '!');

        await waitFor(() => {
            const saveBtn = screen.getByRole('button', { name: /^save$/i });
            expect(saveBtn).not.toBeDisabled();
        });

        await user.click(screen.getByRole('button', { name: /^save$/i }));

        await waitFor(() => {
            expect(api.patchVoiceMetadata).toHaveBeenCalledWith(VOICE_ID, expect.objectContaining({
                attributes: expect.objectContaining({ class: 'human', gender: 'feminine', age: 'adult' }),
            }));
        });
    });

    it('defaults the Overview disclosure to collapsed when required metadata fields are already complete (2026-07-15 follow-up)', async () => {
        // mockMetadata has class/gender/age all set -- "complete".
        renderAtPath(`/voices/${VOICE_ID}`);

        await waitFor(() => {
            expect(screen.getByText('Aria Nova')).toBeInTheDocument();
        });

        const summary = screen.getByText('Voice details').closest('summary') as HTMLElement;
        const details = summary.closest('details') as HTMLDetailsElement;
        await waitFor(() => {
            expect(details).not.toHaveAttribute('open');
        });
    });

    it('defaults the Overview disclosure to open when a required metadata field is missing (2026-07-15 follow-up)', async () => {
        const incompleteMetadata: VoiceMetadata = {
            ...mockMetadata,
            attributes: { class: 'human', gender: undefined as any, age: 'adult' },
        };
        renderAtPath(`/voices/${VOICE_ID}`, VOICE_ID, [incompleteMetadata]);

        await waitFor(() => {
            expect(screen.getByText('Aria Nova')).toBeInTheDocument();
        });

        const summary = screen.getByText('Voice details').closest('summary') as HTMLElement;
        const details = summary.closest('details') as HTMLDetailsElement;
        await waitFor(() => {
            expect(details).toHaveAttribute('open');
        });
    });

    it('collapses/expands the Overview disclosure via the native <details> toggle without gating Save on visibility', async () => {
        const user = userEvent.setup();
        const incompleteMetadata: VoiceMetadata = {
            ...mockMetadata,
            attributes: { class: 'human', gender: undefined as any, age: 'adult' },
        };
        renderAtPath(`/voices/${VOICE_ID}`, VOICE_ID, [incompleteMetadata]);

        await waitFor(() => {
            expect(screen.getByText('Aria Nova')).toBeInTheDocument();
        });

        const summary = screen.getByText('Voice details').closest('summary') as HTMLElement;
        const details = summary.closest('details') as HTMLDetailsElement;

        // Open by default here (missing required field) -- fields visible
        // without any trigger click.
        await waitFor(() => {
            expect(details).toHaveAttribute('open');
        });
        expect(screen.getByLabelText(/description/i)).toBeVisible();
        const saveBtnWhenOpen = screen.getByRole('button', { name: /^save$/i });
        const disabledWhenOpen = saveBtnWhenOpen.hasAttribute('disabled');

        // Collapsing hides the fields but doesn't unmount them, and the Save
        // button's enabled/disabled state (driven by OverviewTab's own
        // required-fields gating, untouched by this task) is identical
        // whether the disclosure is open or closed -- toggling visibility
        // isn't itself gating Save.
        await user.click(summary);
        expect(details).not.toHaveAttribute('open');
        const saveBtnWhenClosed = screen.getByRole('button', { name: /^save$/i });
        expect(saveBtnWhenClosed.hasAttribute('disabled')).toBe(disabledWhenOpen);

        // Re-expanding restores visibility.
        await user.click(summary);
        expect(details).toHaveAttribute('open');
        expect(screen.getByLabelText(/description/i)).toBeVisible();
    });

    it('does not force-reopen the Overview disclosure after the user manually collapses it (respects manual toggle)', async () => {
        const user = userEvent.setup();
        // Complete metadata -- defaults collapsed. Manually expand, then
        // trigger a metadata refresh (e.g. a Save) for the SAME voice id
        // and confirm the disclosure stays open (the init effect must not
        // re-fire and fight the user's toggle).
        renderAtPath(`/voices/${VOICE_ID}`);

        await waitFor(() => {
            expect(screen.getByText('Aria Nova')).toBeInTheDocument();
        });

        const summary = screen.getByText('Voice details').closest('summary') as HTMLElement;
        const details = summary.closest('details') as HTMLDetailsElement;

        await waitFor(() => {
            expect(details).not.toHaveAttribute('open');
        });

        await user.click(summary);
        expect(details).toHaveAttribute('open');

        // Simulate a metadata refresh for the same voice (e.g. after Save)
        // by resolving the metadata fetch again with a new object of the
        // same id/completeness.
        (api.patchVoiceMetadata as ReturnType<typeof vi.fn>).mockResolvedValue({ ...mockMetadata });
        const saveBtn = screen.getByRole('button', { name: /^save$/i });
        await user.click(saveBtn);

        await waitFor(() => {
            expect(details).toHaveAttribute('open');
        });
    });

    it('opens the real Publish to Hugging Face flow via the header overflow menu (not a decorative placeholder)', async () => {
        const user = userEvent.setup();
        const { container } = renderAtPath(`/voices/${VOICE_ID}`);

        await waitFor(() => {
            expect(screen.getByText('Aria Nova')).toBeInTheDocument();
        });

        expect(screen.queryByText('planned')).toBeNull();

        // H-2 (2026-07-15 follow-up): Publish is now inside the header's
        // single overflow ActionMenu, not a standalone button.
        const headerActions = container.querySelector('.voice-detail-header__actions') as HTMLElement;
        const menuTrigger = within(headerActions).getByRole('button', { name: 'More actions for Aria Nova' });
        await user.click(menuTrigger);

        const publishBtn = await screen.findByRole('button', { name: /publish to hugging face/i });
        expect(publishBtn.tagName).toBe('BUTTON');
        expect(publishBtn).not.toBeDisabled();
        await user.click(publishBtn);

        await waitFor(() => {
            expect(screen.getByRole('dialog', { name: /publish to hugging face/i })).toBeInTheDocument();
        });
        expect(screen.getByLabelText('Hugging Face repo')).toBeInTheDocument();
    });

    // ---------------------------------------------------------------------------
    // Header action-row consolidation (H-2) + delete-via-ConfirmModal (H-1)
    // -- 2026-07-15 design-critique follow-up
    // ---------------------------------------------------------------------------
    describe('header overflow menu (2026-07-15 follow-up)', () => {
        function getHeaderMenuTrigger(container: HTMLElement) {
            const headerActions = container.querySelector('.voice-detail-header__actions') as HTMLElement;
            return within(headerActions).getByRole('button', { name: 'More actions for Aria Nova' });
        }

        it('voice delete leaves at once for the Voices page with the delete handed over (undo window lives there), no confirm, no request yet', async () => {
            const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
            const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue({ ok: true } as Response);
            const user = userEvent.setup();
            const { container } = renderAtPath(`/voices/${VOICE_ID}`);
            await waitFor(() => {
                expect(screen.getByText('Aria Nova')).toBeInTheDocument();
            });

            await user.click(getHeaderMenuTrigger(container));
            await user.click(await screen.findByRole('button', { name: /^delete voice$/i }));

            expect(await screen.findByTestId('voices-page')).toBeInTheDocument();
            expect(screen.queryByRole('dialog')).toBeNull();
            expect(screen.getByTestId('handed-over')).toHaveTextContent(
                JSON.stringify({ id: VOICE_ID, name: 'Aria Nova', profileNames: ['Aria Nova/Default'] })
            );
            expect(fetchSpy).not.toHaveBeenCalledWith(expect.stringContaining('/api/speakers/'), expect.objectContaining({ method: 'DELETE' }));
            expect(confirmSpy).not.toHaveBeenCalled();

            confirmSpy.mockRestore();
            fetchSpy.mockRestore();
        });
    });

    it('renders the build-status phase stepper on the selected variant\'s own panel, not as a shared voice-level strip (user-reported, 2026-07-16)', async () => {
        const { container } = renderAtPath(`/voices/${VOICE_ID}`);
        await waitFor(() => {
            expect(screen.getByText('Aria Nova')).toBeInTheDocument();
        });

        // The old voice-level status strip is gone entirely.
        expect(container.querySelector('.voice-detail-header__status-strip')).toBeNull();

        // The per-variant PhaseStepper (Samples/Build/Test/Ready) now lives on
        // the selected variant's own VariantEditor panel instead.
        expect(screen.getByRole('list', { name: /voice setup progress/i })).toBeInTheDocument();
        expect(screen.getByText('Variants')).toBeInTheDocument();
    });

    // ---------------------------------------------------------------------------
    // Script action — task 008 (retire tabs): routes selection instead of
    // switching tabs (the old Test tab it used to switch to is retired; its
    // content has no new home yet -- that's task 009's job).
    // ---------------------------------------------------------------------------

    it('keeps the switcher\'s active variant selected when Script is activated from it (no reset to the default)', async () => {
        const variantB: SpeakerProfile = {
            ...mockReadyProfile,
            name: 'Aria Nova - Angry',
            variant_name: 'Angry',
            is_default: false,
            test_text: 'Angry variant script',
        };
        const variantAWithText: SpeakerProfile = { ...mockReadyProfile, test_text: 'Default variant script' };

        const user = userEvent.setup();
        renderAtPath(`/voices/${VOICE_ID}`, VOICE_ID, [mockMetadata], [variantAWithText, variantB]);
        await waitFor(() => {
            expect(screen.getByText('Aria Nova')).toBeInTheDocument();
        });

        // Select variant B ("Angry") in the switcher before activating Script.
        await user.click(await screen.findByRole('option', { name: /Angry/ }));
        expect(screen.getByRole('option', { name: /Angry/ })).toHaveAttribute('aria-selected', 'true');

        // Script is consolidated into the per-variant ActionMenu overflow (task 009).
        await user.click(await screen.findByTitle('More actions'));
        await user.click(screen.getByRole('button', { name: /^Script$/i }));

        // Still on variant B -- Script routed selection (a no-op here since B
        // was already selected), not a tab switch back to some other default.
        expect(screen.getByRole('option', { name: /Angry/ })).toHaveAttribute('aria-selected', 'true');
    });

    it('defaults the Variants section to the default variant on load (not via Script) — no regression', async () => {
        const variantB: SpeakerProfile = {
            ...mockReadyProfile,
            name: 'Aria Nova - Angry',
            variant_name: 'Angry',
            is_default: false,
            test_text: 'Angry variant script',
        };
        const variantAWithText: SpeakerProfile = {
            ...mockReadyProfile,
            test_text: 'Default variant script',
            is_variant_default: true,
        };

        renderAtPath(`/voices/${VOICE_ID}`, VOICE_ID, [mockMetadata], [variantAWithText, variantB]);
        await waitFor(() => {
            expect(screen.getByText('Aria Nova')).toBeInTheDocument();
        });

        // The default variant ("Default") is selected on load, without ever
        // touching the switcher or the Script action.
        await waitFor(() => {
            expect(screen.getByRole('option', { name: /Default/ })).toHaveAttribute('aria-selected', 'true');
        });
    });

    // ---------------------------------------------------------------------------
    // Mobile tag-pill wall — HIG review item 4a
    // ---------------------------------------------------------------------------
});
