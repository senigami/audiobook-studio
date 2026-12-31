/**
 * VoiceDetail: the voice editor column of the Voices page (M4, #548).
 * Header, Sound rows near the top, About and Details, then the variant
 * editor. Ported from the retired Voice Lab page tests, plus the Sound rows.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { VoiceDetail, type VoiceDetailProps } from '@/pages/VoiceLab/VoiceDetail';
import { engineStatus } from '@/pages/VoiceLab/components/VoiceSoundSection';
import type { SpeakerProfile, TtsEngine, VoiceMetadata } from '@/types';

vi.mock('@/api', () => ({
    api: {
        uploadHfVoice: vi.fn(),
        patchVoiceMetadata: vi.fn(),
        uploadVoiceIcon: vi.fn(),
    },
}));

import { api } from '@/api';

const VOICE_ID = 'voice-abc-123';

const metadata: VoiceMetadata = {
    id: VOICE_ID,
    name: 'Aria Nova',
    description: 'A warm, expressive narrator voice.',
    attributes: { class: 'human', gender: 'feminine', age: 'adult' },
    is_untagged: false,
};

const readyProfile: SpeakerProfile = {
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
} as unknown as SpeakerProfile;

const engines: TtsEngine[] = [
    { engine_id: 'xtts', display_name: 'XTTS v2', status: 'ready', verified: true, enabled: true, languages: ['en'] } as unknown as TtsEngine,
];

function props(overrides: Partial<VoiceDetailProps> = {}): VoiceDetailProps {
    return {
        voice: { id: VOICE_ID, name: 'Aria Nova', profiles: [readyProfile], canSpeak: true },
        metadata,
        engines,
        testProgress: {},
        buildingProfiles: {},
        usageCount: 1,
        onRefresh: vi.fn(),
        onBuildNow: vi.fn().mockResolvedValue(true),
        onDeleteVariant: vi.fn(),
        requestConfirm: vi.fn(),
        onAddVariant: vi.fn(),
        onMoveVariant: vi.fn(),
        onMetadataSaved: vi.fn(),
        onRename: vi.fn(),
        onExport: vi.fn(),
        onSetDefault: vi.fn(),
        onDelete: vi.fn(),
        onOpenEngines: vi.fn(),
        ...overrides,
    };
}

const header = () => screen.getByRole('banner');

describe('VoiceDetail', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        global.fetch = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) }) as any;
    });

    it('enables Save once the details arrive after the first render (the form starts from them, not from the empty stand-in)', async () => {
        vi.mocked(api.patchVoiceMetadata).mockResolvedValue({ ...metadata });
        const { rerender } = render(<VoiceDetail {...props({ metadata: null })} />);
        rerender(<VoiceDetail {...props()} />);

        const user = userEvent.setup();
        await user.type(screen.getByLabelText('Description'), '!');
        expect(screen.getByRole('button', { name: 'Save' })).not.toBeDisabled();
        await user.click(screen.getByRole('button', { name: 'Save' }));

        await waitFor(() => {
            expect(api.patchVoiceMetadata).toHaveBeenCalledWith(VOICE_ID, expect.objectContaining({
                attributes: expect.objectContaining({ class: 'human', gender: 'feminine', age: 'adult' }),
            }));
        });
    });

    it('opens the real Publish to Hugging Face sheet from the header More menu', async () => {
        const user = userEvent.setup();
        render(<VoiceDetail {...props()} />);

        await user.click(within(header()).getByRole('button', { name: 'More actions for Aria Nova' }));
        await user.click(await screen.findByRole('button', { name: /publish to hugging face/i }));

        expect(await screen.findByRole('dialog', { name: /publish to hugging face/i })).toBeInTheDocument();
        expect(screen.getByLabelText('Hugging Face repo')).toBeInTheDocument();
    });

    it('Delete voice hands the delete to the page (its Undo window), with no confirm and no request', async () => {
        const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
        const p = props();
        const user = userEvent.setup();
        render(<VoiceDetail {...p} />);

        await user.click(within(header()).getByRole('button', { name: 'More actions for Aria Nova' }));
        await user.click(await screen.findByRole('button', { name: 'Delete voice' }));

        expect(p.onDelete).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(confirmSpy).not.toHaveBeenCalled();
        expect(global.fetch).not.toHaveBeenCalledWith(expect.stringContaining('/api/speakers/'), expect.objectContaining({ method: 'DELETE' }));
        confirmSpy.mockRestore();
    });

    it('keeps the build stepper on the chosen variant\'s own panel', () => {
        render(<VoiceDetail {...props()} />);
        expect(screen.getByRole('list', { name: /voice setup progress/i })).toBeInTheDocument();
    });

    it('opens on the default variant, and Script keeps the variant you picked', async () => {
        const variantB = { ...readyProfile, name: 'Aria Nova - Angry', variant_name: 'Angry', is_default: false, test_text: 'Angry' } as SpeakerProfile;
        const variantA = { ...readyProfile, test_text: 'Default', is_variant_default: true } as SpeakerProfile;
        const user = userEvent.setup();
        render(<VoiceDetail {...props({ voice: { id: VOICE_ID, name: 'Aria Nova', profiles: [variantA, variantB], canSpeak: true } })} />);

        await waitFor(() => expect(screen.getByRole('button', { name: /^Default(?! variant for)/ })).toHaveAttribute('aria-current', 'true'));

        await user.click(screen.getByRole('button', { name: /^Angry/ }));
        await user.click(await screen.findByTitle('More actions'));
        await user.click(screen.getByRole('button', { name: /^Script$/i }));
        expect(screen.getByRole('button', { name: /^Angry/ })).toHaveAttribute('aria-current', 'true');
    });

    it('Add variant in the variant editor calls the page\'s add-variant handler', async () => {
        const p = props();
        render(<VoiceDetail {...p} />);
        fireEvent.click(screen.getByRole('button', { name: /add variant/i }));
        expect(p.onAddVariant).toHaveBeenCalled();
    });

    describe('Sound rows', () => {
        it('name the engine and its state, count recordings and list variants', () => {
            render(<VoiceDetail {...props()} />);
            const engine = screen.getByRole('button', { name: /^Engine, XTTS v2/ });
            expect(within(engine).getByTestId('voice-engine-status')).toHaveTextContent('On');
            expect(screen.getByRole('button', { name: /^Samples, 3 recordings/ })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: /^Variants, Default/ })).toBeInTheDocument();
        });

        it('the Engine row opens Engines; Samples moves focus to the variant editor', () => {
            const p = props();
            render(<VoiceDetail {...p} />);
            fireEvent.click(screen.getByRole('button', { name: /^Engine,/ }));
            expect(p.onOpenEngines).toHaveBeenCalled();
            fireEvent.click(screen.getByRole('button', { name: /^Samples,/ }));
            expect(document.activeElement).toBe(document.getElementById('voice-variants'));
        });

        it('engineStatus reads the engine\'s state, never its id', () => {
            expect(engineStatus('', undefined)).toEqual({ label: 'Off', tone: 'warning' });
            expect(engineStatus('gone', undefined)).toEqual({ label: 'Not installed', tone: 'error' });
            const base = engines[0];
            expect(engineStatus('xtts', { ...base, enabled: false })).toEqual({ label: 'Off', tone: 'warning' });
            expect(engineStatus('xtts', { ...base, status: 'needs_setup' } as TtsEngine)).toEqual({ label: 'Not ready', tone: 'warning' });
            expect(engineStatus('xtts', base)).toEqual({ label: 'On', tone: 'success' });
        });
    });
});
