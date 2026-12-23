import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { StockVoicePicker } from '@/pages/Voices/components/StockVoicePicker';
import { api } from '@/api';

vi.mock('@/api', () => ({
    api: { fetchEngineVoices: vi.fn() },
}));

const fetchEngineVoices = vi.mocked(api.fetchEngineVoices);

const VOICES = [
    { id: 'v1', name: 'Rachel', labels: { accent: 'american', gender: 'female' }, preview_url: 'https://cdn.example/rachel.mp3', category: 'premade' },
    { id: 'v2', name: 'Adam', labels: { accent: 'british' }, preview_url: null, category: 'premade' },
    { id: 'v3', name: 'Domi', labels: {}, preview_url: 'https://cdn.example/domi.mp3', category: 'premade' },
];

const bus = vi.hoisted(() => ({
    state: { scope: null as string | null, audioUrl: null as string | null, playing: false },
}));
vi.mock('@/store/playerBus', () => ({
    usePlayerBus: vi.fn(() => bus.state),
    loadAndPlay: vi.fn(),
    pause: vi.fn(),
}));

import { loadAndPlay, pause } from '@/store/playerBus';

beforeEach(() => {
    fetchEngineVoices.mockReset();
    vi.mocked(loadAndPlay).mockReset();
    vi.mocked(pause).mockReset();
    bus.state = { scope: null, audioUrl: null, playing: false };
});

const setup = (value = '', onChange = vi.fn()) => {
    render(<StockVoicePicker engineId="elevenlabs" value={value} onChange={onChange} />);
    return onChange;
};

describe('StockVoicePicker', () => {
    it('asks the engine for its voices and lists them', async () => {
        fetchEngineVoices.mockResolvedValue({ engine_id: 'elevenlabs', voices: VOICES });
        setup();

        expect(await screen.findByRole('option', { name: /Rachel/ })).toBeInTheDocument();
        expect(screen.getByRole('option', { name: /Adam/ })).toBeInTheDocument();
        expect(fetchEngineVoices).toHaveBeenCalledWith('elevenlabs');
        expect(screen.getByText(/american/)).toBeInTheDocument();
    });

    it('filters by name and by label as you type', async () => {
        fetchEngineVoices.mockResolvedValue({ engine_id: 'elevenlabs', voices: VOICES });
        setup();
        await screen.findByRole('option', { name: /Rachel/ });

        fireEvent.change(screen.getByLabelText('Search voices'), { target: { value: 'brit' } });

        expect(await screen.findByRole('option', { name: /Adam/ })).toBeInTheDocument();
        expect(screen.queryByRole('option', { name: /Rachel/ })).not.toBeInTheDocument();
    });

    it('says so when nothing matches the search', async () => {
        fetchEngineVoices.mockResolvedValue({ engine_id: 'elevenlabs', voices: VOICES });
        setup();
        await screen.findByRole('option', { name: /Rachel/ });

        fireEvent.change(screen.getByLabelText('Search voices'), { target: { value: 'zzz' } });

        expect(await screen.findByText('No voices match your search.')).toBeInTheDocument();
    });

    it('saves the chosen voice id through onChange', async () => {
        fetchEngineVoices.mockResolvedValue({ engine_id: 'elevenlabs', voices: VOICES });
        const onChange = setup();

        fireEvent.click(await screen.findByRole('option', { name: /Adam/ }));

        expect(onChange).toHaveBeenCalledWith('v2');
    });

    it('marks the current voice as selected', async () => {
        fetchEngineVoices.mockResolvedValue({ engine_id: 'elevenlabs', voices: VOICES });
        setup('v2');

        expect(await screen.findByRole('option', { name: /Adam/ })).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByRole('option', { name: /Rachel/ })).toHaveAttribute('aria-selected', 'false');
    });

    it('still accepts a pasted voice id', async () => {
        fetchEngineVoices.mockResolvedValue({ engine_id: 'elevenlabs', voices: VOICES });
        const onChange = setup('v1');
        await screen.findByRole('option', { name: /Rachel/ });

        fireEvent.change(screen.getByLabelText('Voice id'), { target: { value: 'pasted123' } });

        expect(onChange).toHaveBeenCalledWith('pasted123');
        expect(screen.getByLabelText('Voice id')).toHaveValue('v1');
    });

    it('plays a voice preview on the shared player without choosing the voice', async () => {
        fetchEngineVoices.mockResolvedValue({ engine_id: 'elevenlabs', voices: VOICES });
        const onChange = setup();
        await screen.findByRole('option', { name: /Rachel/ });

        fireEvent.click(screen.getByRole('button', { name: 'Play preview of Rachel' }));

        expect(loadAndPlay).toHaveBeenCalledWith(expect.objectContaining({ scope: 'preview', audioUrl: 'https://cdn.example/rachel.mp3' }));
        expect(onChange).not.toHaveBeenCalled();
    });

    it('pauses the preview that is playing when its button is pressed again', async () => {
        bus.state = { scope: 'preview', audioUrl: 'https://cdn.example/rachel.mp3', playing: true };
        fetchEngineVoices.mockResolvedValue({ engine_id: 'elevenlabs', voices: VOICES });
        setup();
        await screen.findByRole('option', { name: /Rachel/ });

        fireEvent.click(screen.getByRole('button', { name: 'Pause preview of Rachel' }));

        expect(pause).toHaveBeenCalled();
        expect(loadAndPlay).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'Play preview of Domi' })).toBeInTheDocument();
    });

    it('offers no play button for a voice without a preview', async () => {
        fetchEngineVoices.mockResolvedValue({ engine_id: 'elevenlabs', voices: VOICES });
        setup();
        await screen.findByRole('option', { name: /Adam/ });

        expect(screen.queryByRole('button', { name: /preview of Adam/ })).not.toBeInTheDocument();
    });

    it('shows the failure in plain words and keeps the id field usable', async () => {
        fetchEngineVoices.mockRejectedValue(new Error('The engine could not list its voices. Check its settings on the Engines page.'));
        const onChange = setup();

        expect(await screen.findByText(/could not list its voices/)).toBeInTheDocument();
        fireEvent.change(screen.getByLabelText('Voice id'), { target: { value: 'manual' } });
        expect(onChange).toHaveBeenCalledWith('manual');
    });

    it('says when the account has no voices', async () => {
        fetchEngineVoices.mockResolvedValue({ engine_id: 'elevenlabs', voices: [] });
        setup();

        expect(await screen.findByText('This engine returned no voices.')).toBeInTheDocument();
    });
});
