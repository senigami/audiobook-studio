/**
 * VoiceDetailHeader: the voice editor's header (M4, #548). Name, usage,
 * Play sample, and one More menu that keeps every icon action (upload,
 * replace, copy prompt) reachable; an image dropped on the avatar uploads.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { VoiceDetailHeader, usageLabel, type VoiceDetailHeaderProps } from '@/pages/VoiceLab/components/VoiceDetailHeader';
import { buildIconPrompt } from '@/pages/VoiceLab/iconPrompt';
import type { VoiceMetadata } from '@/types';

vi.mock('@/api', () => ({
    api: {
        uploadVoiceIcon: vi.fn(),
    },
}));

import { api } from '@/api';

/** Same FakeImage seam used by IconUpload.test.tsx -- jsdom can't decode real images. */
class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    naturalWidth = 0;
    naturalHeight = 0;
    private _src = '';
    static behavior: 'square' | 'nonsquare' = 'square';

    set src(_value: string) {
        this._src = _value;
        queueMicrotask(() => {
            this.naturalWidth = 400;
            this.naturalHeight = FakeImage.behavior === 'square' ? 400 : 300;
            this.onload?.();
        });
    }
    get src() {
        return this._src;
    }
}

function makeFile(name = 'photo.png', type = 'image/png') {
    return new File(['fake-bytes'], name, { type });
}

const mockVoice: VoiceMetadata = {
    id: 'voice-abc',
    name: 'Aria Nova',
    description: 'A calm narrator.',
    attributes: { class: 'human', gender: 'feminine', age: 'adult' },
    tags: [],
    is_untagged: false,
};

const readyProfile = {
    name: 'Aria Nova',
    speaker_id: 'voice-abc',
    variant_name: 'Default',
    engine: 'xtts',
    is_default: false,
    wav_count: 3,
    speed: 1,
    preview_url: '/api/voices/Aria%20Nova/preview.mp3',
} as any;

const xtts = [{ engine_id: 'xtts', display_name: 'XTTS', enabled: true, status: 'ready' }] as any;

function baseProps(overrides: Partial<VoiceDetailHeaderProps> = {}): VoiceDetailHeaderProps {
    return {
        voiceId: 'voice-abc',
        name: 'Aria Nova',
        metadata: mockVoice,
        profiles: [readyProfile],
        engines: xtts,
        buildingProfiles: {},
        usageCount: 2,
        onBuildNow: vi.fn().mockResolvedValue(true),
        onRename: vi.fn(),
        onExport: vi.fn(),
        onPublish: vi.fn(),
        onSetDefault: vi.fn(),
        onDelete: vi.fn(),
        ...overrides,
    };
}

async function chooseFromMore(label: RegExp | string) {
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Aria Nova' }));
    fireEvent.click(await screen.findByRole('button', { name: label }));
}

describe('VoiceDetailHeader', () => {
    const originalImage = global.Image;

    beforeEach(() => {
        vi.clearAllMocks();
        (global as any).Image = FakeImage;
        global.URL.createObjectURL = vi.fn(() => 'blob:fake');
        global.URL.revokeObjectURL = vi.fn();
    });

    afterEach(() => {
        (global as any).Image = originalImage;
    });

    it('shows the name, how many books use the voice and Play sample', () => {
        render(<VoiceDetailHeader {...baseProps()} />);
        expect(screen.getByRole('heading', { name: 'Aria Nova' })).toBeInTheDocument();
        expect(screen.getByText('Used in 2 books')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Play sample' })).not.toBeDisabled();
    });

    it('usageLabel words the count and says nothing while it is unknown', () => {
        expect(usageLabel(null)).toBeNull();
        expect(usageLabel(0)).toBe('Not used in a book yet');
        expect(usageLabel(1)).toBe('Used in 1 book');
        expect(usageLabel(3)).toBe('Used in 3 books');
    });

    it('with no sample yet, the main button builds the voice instead', async () => {
        const onBuildNow = vi.fn().mockResolvedValue(true);
        render(<VoiceDetailHeader {...baseProps({ profiles: [{ ...readyProfile, preview_url: null }], onBuildNow })} />);
        fireEvent.click(screen.getByRole('button', { name: 'Build voice' }));
        expect(onBuildNow).toHaveBeenCalledWith('Aria Nova', [], 'voice-abc', 'Default');
    });

    it('with its engine off, Play is disabled and says why', () => {
        const off = [{ engine_id: 'xtts', display_name: 'XTTS', enabled: false, status: 'ready' }] as any;
        render(<VoiceDetailHeader {...baseProps({ engines: off, profiles: [{ ...readyProfile, preview_url: null }] })} />);
        const play = screen.getByRole('button', { name: 'Play sample' });
        expect(play).toBeDisabled();
        expect(play).toHaveAttribute('title', "This voice's engine is off");
    });

    it('with a missing key, Play is disabled and names the key', () => {
        const cloud = [{
            engine_id: 'xtts', display_name: 'Cloud', enabled: false, status: 'needs_setup', current_settings: {},
            settings_schema: { required: ['api_key'], properties: { api_key: { secret: true } } },
        }] as any;
        render(<VoiceDetailHeader {...baseProps({ engines: cloud, profiles: [{ ...readyProfile, preview_url: null }] })} />);
        expect(screen.getByRole('button', { name: 'Play sample' })).toHaveAttribute('title', 'Cloud needs a key. Add it on the Engines page.');
    });

    it('More holds rename, export, publish and delete, each wired to its handler', async () => {
        const props = baseProps();
        render(<VoiceDetailHeader {...props} />);
        await chooseFromMore('Rename voice…');
        expect(props.onRename).toHaveBeenCalled();
        await chooseFromMore('Export voice…');
        expect(props.onExport).toHaveBeenCalled();
        await chooseFromMore('Publish to Hugging Face…');
        expect(props.onPublish).toHaveBeenCalled();
        await chooseFromMore('Delete voice');
        expect(props.onDelete).toHaveBeenCalled();
    });

    it('Set as app default names the variant that speaks for the voice', async () => {
        const props = baseProps();
        render(<VoiceDetailHeader {...props} />);
        await chooseFromMore('Set as app default');
        expect(props.onSetDefault).toHaveBeenCalledWith('Aria Nova');
    });

    it('uploads a new icon from More, then offers Replace icon', async () => {
        FakeImage.behavior = 'square';
        (api.uploadVoiceIcon as any).mockResolvedValue({ image: 'icon.png' });

        render(<VoiceDetailHeader {...baseProps()} />);

        const input = screen.getByLabelText('Upload voice icon') as HTMLInputElement;
        const click = vi.spyOn(input, 'click');
        await chooseFromMore('Upload icon…');
        expect(click).toHaveBeenCalled();
        fireEvent.change(input, { target: { files: [makeFile()] } });

        await waitFor(() => {
            expect(api.uploadVoiceIcon).toHaveBeenCalledWith('voice-abc', expect.any(File));
        });
        fireEvent.click(screen.getByRole('button', { name: 'More actions for Aria Nova' }));
        expect(await screen.findByRole('button', { name: 'Replace icon…' })).toBeInTheDocument();
    });

    it('bumps the icon src after an upload so the browser fetches the new image', async () => {
        FakeImage.behavior = 'square';
        (api.uploadVoiceIcon as any).mockResolvedValue({ image: 'icon.png' });

        const { container } = render(<VoiceDetailHeader {...baseProps({ metadata: { ...mockVoice, image: 'icon.png' } })} />);
        const before = (container.querySelector('.voice-avatar img') as HTMLImageElement).src;

        fireEvent.change(screen.getByLabelText('Upload voice icon'), { target: { files: [makeFile()] } });

        await waitFor(() => {
            const after = (container.querySelector('.voice-avatar img') as HTMLImageElement).src;
            expect(after).not.toBe(before);
        });
    });

    it('an Unassigned voice loads and uploads its icon under its folder id, not the list id', async () => {
        FakeImage.behavior = 'square';
        (api.uploadVoiceIcon as any).mockResolvedValue({ image: 'icon.png' });

        const { container } = render(<VoiceDetailHeader {...baseProps({ voiceId: 'unassigned-Cara', manifestId: 'cara', metadata: { ...mockVoice, id: 'cara', image: 'icon.png' } })} />);
        expect((container.querySelector('.voice-avatar img') as HTMLImageElement).getAttribute('src')).toBe('/api/voices/cara/icon');

        fireEvent.drop(screen.getByTestId('voice-detail-avatar'), { dataTransfer: { files: [makeFile()] } });
        await waitFor(() => expect(api.uploadVoiceIcon).toHaveBeenCalledWith('cara', expect.any(File)));
    });

    it('uploads an image dropped on the avatar', async () => {
        FakeImage.behavior = 'square';
        (api.uploadVoiceIcon as any).mockResolvedValue({ image: 'icon.png' });

        render(<VoiceDetailHeader {...baseProps()} />);
        fireEvent.drop(screen.getByTestId('voice-detail-avatar'), { dataTransfer: { files: [makeFile()] } });

        await waitFor(() => {
            expect(api.uploadVoiceIcon).toHaveBeenCalledWith('voice-abc', expect.any(File));
        });
    });

    it('shows an upload error under the header instead of swallowing it', async () => {
        FakeImage.behavior = 'square';
        (api.uploadVoiceIcon as any).mockRejectedValue(new Error('Icon must be square (1:1 aspect ratio). Got 400×300.'));

        render(<VoiceDetailHeader {...baseProps()} />);
        fireEvent.change(screen.getByLabelText('Upload voice icon'), { target: { files: [makeFile()] } });

        await waitFor(() => {
            expect(screen.getByRole('alert')).toHaveTextContent('Icon must be square (1:1 aspect ratio). Got 400×300.');
        });
    });

    it('Copy icon prompt is labelled and copies the prompt built from the voice', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.assign(navigator, { clipboard: { writeText } });
        render(<VoiceDetailHeader {...baseProps()} />);
        await chooseFromMore('Copy icon prompt');
        await waitFor(() => expect(writeText).toHaveBeenCalledWith(buildIconPrompt(mockVoice)));
    });
});
