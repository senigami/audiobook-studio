/**
 * VoicesBlockedBanner (M4, #547): one sentence for why voices can't speak
 * and the one fix, worded from each engine's own name and state.
 */
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi } from 'vitest';
import { VoicesBlockedBanner, summarizeBlockedVoices } from '@/pages/Voices/components/VoicesBlockedBanner';
import type { VoiceGroup } from '@/hooks/useVoicesData';
import type { TtsEngine } from '@/types';

function voice(name: string, engine: string | null): VoiceGroup {
    return {
        id: name,
        name,
        canSpeak: false,
        profiles: [{ name, wav_count: 1, speed: 1, is_default: false, preview_url: null, engine } as any],
    };
}

const engine = (id: string, extra: Partial<TtsEngine> = {}) =>
    ({ engine_id: id, display_name: id.toUpperCase(), enabled: false, status: 'ready', ...extra }) as unknown as TtsEngine;

describe('summarizeBlockedVoices', () => {
    it('says nothing when every voice can speak', () => {
        expect(summarizeBlockedVoices([], [])).toBeNull();
    });

    it('one engine that is off and can be turned on: names it and offers Turn on', () => {
        const s = summarizeBlockedVoices([voice('A', 'cloud'), voice('B', 'cloud')], [engine('cloud')]);
        expect(s).toEqual({
            title: "2 voices can't speak yet",
            detail: 'They use CLOUD, which is turned off. Turn it on to preview and render with them.',
            fix: { kind: 'turn-on', engineId: 'cloud', label: 'Turn on CLOUD' },
        });
    });

    it('singular wording for one voice', () => {
        const s = summarizeBlockedVoices([voice('A', 'cloud')], [engine('cloud')]);
        expect(s?.title).toBe("1 voice can't speak yet");
        expect(s?.detail).toBe('It uses CLOUD, which is turned off. Turn it on to preview and render with it.');
    });

    it('an engine the Engines page would not let you turn on sends you to Engines', () => {
        const s = summarizeBlockedVoices([voice('A', 'cloud')], [engine('cloud', { status: 'needs_setup', can_enable: false } as any)]);
        expect(s?.detail).toBe("It uses CLOUD, which isn't ready yet. Finish setting it up in Engines.");
        expect(s?.fix).toEqual({ kind: 'open-engines', label: 'Open Engines' });
    });

    it('voices that name no engine: no engine is on; one engine that can be turned on is offered', () => {
        const none = summarizeBlockedVoices([voice('A', null), voice('B', null)], []);
        expect(none?.detail).toBe('No engine is on, so they have nothing to speak with. Turn one on in Engines.');
        expect(none?.fix.kind).toBe('open-engines');

        const one = summarizeBlockedVoices([voice('A', null)], [engine('local'), engine('other', { status: 'needs_setup', can_enable: false } as any)]);
        expect(one?.detail).toBe('No engine is on, so it has nothing to speak with. Turn on LOCAL to use it.');
        expect(one?.fix).toEqual({ kind: 'turn-on', engineId: 'local', label: 'Turn on LOCAL' });

        const two = summarizeBlockedVoices([voice('A', null)], [engine('one'), engine('two')]);
        expect(two?.fix.kind).toBe('open-engines');
    });

    it('voices that name one engine plus voices that name none: turning that engine on fixes them all', () => {
        const s = summarizeBlockedVoices([voice('A', 'cloud'), voice('B', null)], [engine('cloud'), engine('local')]);
        expect(s?.fix).toEqual({ kind: 'turn-on', engineId: 'cloud', label: 'Turn on CLOUD' });
    });

    it('voices on different engines, or an engine that is not installed, get the general sentence', () => {
        expect(summarizeBlockedVoices([voice('A', 'one'), voice('B', 'two')], [engine('one'), engine('two')])?.detail)
            .toBe('Their engines are off or not installed. Turn them on in Engines.');
        expect(summarizeBlockedVoices([voice('A', 'gone')], [])?.detail)
            .toBe('Its engine is off or not installed. Turn it on in Engines.');
    });
});

describe('VoicesBlockedBanner', () => {
    it('Turn on calls the handler with the engine id and is busy until it finishes', async () => {
        let finish!: () => void;
        const onTurnOnEngine = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
        render(<VoicesBlockedBanner blockedVoices={[voice('A', 'cloud')]} engines={[engine('cloud')]} onTurnOnEngine={onTurnOnEngine} onOpenEngines={vi.fn()} />);

        fireEvent.click(screen.getByRole('button', { name: 'Turn on CLOUD' }));
        expect(onTurnOnEngine).toHaveBeenCalledWith('cloud');
        expect(screen.getByRole('button', { name: 'Turn on CLOUD' })).toBeDisabled();
        await act(async () => { finish(); });
        expect(screen.getByRole('button', { name: 'Turn on CLOUD' })).not.toBeDisabled();
    });

    it('Open Engines calls the navigation handler', () => {
        const onOpenEngines = vi.fn();
        render(<VoicesBlockedBanner blockedVoices={[voice('A', null)]} engines={[]} onTurnOnEngine={vi.fn()} onOpenEngines={onOpenEngines} />);
        fireEvent.click(screen.getByRole('button', { name: 'Open Engines' }));
        expect(onOpenEngines).toHaveBeenCalled();
    });

    it('renders nothing when no voice is blocked', () => {
        const { container } = render(<VoicesBlockedBanner blockedVoices={[]} engines={[]} onTurnOnEngine={vi.fn()} onOpenEngines={vi.fn()} />);
        expect(container).toBeEmptyDOMElement();
    });
});

describe('VoicesBlockedBanner during first start', () => {
    const banner = (state: 'checking' | 'failed') => render(
        <MemoryRouter>
            <VoicesBlockedBanner
                blockedVoices={[voice('A', 'local')]}
                engines={[engine('local', { first_start: { version: 1, state, error: null } })]}
                onTurnOnEngine={vi.fn()}
                onOpenEngines={vi.fn()}
            />
        </MemoryRouter>,
    );

    it('shows the calm note with no button while the engine gets ready', () => {
        banner('checking');
        expect(screen.getByRole('status').textContent).toContain('LOCAL is getting ready');
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('still shows the note when another voice is blocked by a different engine', () => {
        render(
            <MemoryRouter>
                <VoicesBlockedBanner
                    blockedVoices={[voice('A', 'local'), voice('B', 'cloud')]}
                    engines={[engine('local', { first_start: { version: 1, state: 'checking', error: null } }), engine('cloud')]}
                    onTurnOnEngine={vi.fn()}
                    onOpenEngines={vi.fn()}
                />
            </MemoryRouter>,
        );
        expect(screen.getByRole('status').textContent).toContain('LOCAL is getting ready');
        expect(screen.queryByText(/Turn them on/)).toBeNull();
    });

    it('names only that engine\'s voices when another engine can speak', () => {
        render(
            <MemoryRouter>
                <VoicesBlockedBanner
                    blockedVoices={[voice('A', 'local')]}
                    engines={[engine('local', { first_start: { version: 1, state: 'failed', error: null } }), engine('cloud', { enabled: true, verified: true })]}
                    onTurnOnEngine={vi.fn()}
                    onOpenEngines={vi.fn()}
                />
            </MemoryRouter>,
        );
        expect(screen.getByText("LOCAL voices can't speak yet.")).toBeTruthy();
    });

    it('shows Open Engines after a failed check', () => {
        banner('failed');
        expect(screen.getByRole('link', { name: 'Open Engines' })).toBeTruthy();
        expect(screen.queryByText(/Turn it on/)).toBeNull();
    });
});
