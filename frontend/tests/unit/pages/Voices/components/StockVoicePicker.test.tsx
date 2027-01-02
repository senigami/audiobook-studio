import { render, screen, fireEvent, within } from '@testing-library/react';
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

const SPOKEN = [
    { id: 'a', name: 'Alex', labels: { language: 'en-US' }, preview_url: null, category: '' },
    { id: 'd', name: 'Daniel', labels: { language: 'en-GB' }, preview_url: null, category: '' },
    { id: 'k', name: 'Kate', labels: { language: 'en_GB' }, preview_url: null, category: '' },
    { id: 't', name: 'Thomas', labels: { language: 'fr-FR' }, preview_url: null, category: '' },
    { id: 'n', name: 'Nameless', labels: {}, preview_url: null, category: '' },
];

describe('StockVoicePicker languages', () => {
    const load = async (browser: string, value = '') => {
        vi.spyOn(window.navigator, 'language', 'get').mockReturnValue(browser);
        fetchEngineVoices.mockResolvedValue({ engine_id: 'e', voices: SPOKEN });
        const onChange = setup(value);
        await screen.findByRole('listbox');
        return onChange;
    };
    const rows = () => (screen.queryByRole('listbox') ? within(screen.getByRole('listbox')).getAllByRole('option') : []);
    const names = () => rows().map((o) => o.querySelector('.stock-voice-picker__name')?.textContent);
    const menu = () => screen.getByRole('combobox', { name: 'Language' }) as HTMLSelectElement;

    it("starts on the browser's language and names it in words", async () => {
        await load('en-GB');

        expect(menu().value).toBe('en-GB');
        expect([...menu().options].map((o) => o.textContent)).toEqual([
            'All languages', 'English (United Kingdom)', 'English (United States)', 'French (France)',
        ]);
        expect(names()).toEqual(['Daniel', 'Kate']);
        expect(screen.getByRole('option', { name: /Daniel/ })).toHaveTextContent('English (United Kingdom)');
        expect(screen.queryByText('en-GB')).toBeNull();
    });

    it('shows every voice under its language heading for All languages', async () => {
        await load('ja-JP');

        expect(menu().value).toBe('');
        expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-labelledby') && document.getElementById(g.getAttribute('aria-labelledby')!)?.textContent))
            .toEqual(['English (United Kingdom)', 'English (United States)', 'French (France)', 'Language not stated']);
        expect(screen.getByRole('group', { name: 'French (France)' })).toContainElement(screen.getByRole('option', { name: /Thomas/ }));
        expect(names()).toEqual(['Daniel', 'Kate', 'Alex', 'Thomas', 'Nameless']);
    });

    it("starts on the saved voice's language so the choice stays in view", async () => {
        await load('en-GB', 't');

        expect(menu().value).toBe('fr-FR');
        expect(screen.getByRole('option', { name: /Thomas/ })).toHaveAttribute('aria-selected', 'true');
    });

    it('searches within the chosen language only', async () => {
        await load('en-GB');

        fireEvent.change(screen.getByLabelText('Search voices'), { target: { value: 'thomas' } });
        expect(names()).toEqual([]);

        fireEvent.change(menu(), { target: { value: '' } });
        expect(names()).toEqual(['Thomas']);

        fireEvent.change(screen.getByLabelText('Search voices'), { target: { value: 'kingdom' } });
        expect(names()).toEqual(['Daniel', 'Kate']);
    });

    it('has one tab stop in the list and moves with the arrow keys', async () => {
        await load('ja-JP');
        const options = rows();
        expect(options.map((o) => o.tabIndex)).toEqual([0, -1, -1, -1, -1]);

        options[0].focus();
        fireEvent.keyDown(options[0], { key: 'ArrowDown' });
        expect(document.activeElement).toBe(options[1]);
        fireEvent.keyDown(options[1], { key: 'End' });
        expect(document.activeElement).toBe(options[4]);
        fireEvent.keyDown(options[4], { key: 'Home' });
        expect(document.activeElement).toBe(options[0]);
    });

    it('offers no language menu when no voice states a language', async () => {
        fetchEngineVoices.mockResolvedValue({ engine_id: 'e', voices: VOICES });
        setup();
        await screen.findByRole('option', { name: /Rachel/ });

        expect(screen.queryByRole('combobox')).toBeNull();
        expect(screen.queryByRole('group')).toBeNull();
    });
});
