import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { APP_TOAST_EVENT } from '@/utils/toast';
import { useVoicesTabActions } from '@/hooks/useVoicesTabActions';

const xtts = { engine_id: 'xtts', display_name: 'XTTS', enabled: true, status: 'ready' } as any;
const eleven = { engine_id: 'elevenlabs', display_name: 'ElevenLabs', enabled: true, status: 'ready', behavior: { features: ['stock_voices'] } } as any;

const makeState = (over: Record<string, any> = {}) => ({
    newVoiceName: 'Aria',
    newVoiceEngine: 'xtts',
    newVoiceSamples: [],
    newVoiceVoiceId: '',
    newVariantNameModal: 'V2',
    newVariantEngine: 'elevenlabs',
    newVariantVoiceId: '',
    addVariantSpeaker: { speaker: { id: 'sp-1', name: 'Aria' } },
    setIsCreatingVoice: vi.fn(),
    setIsCreateModalOpen: vi.fn(),
    setNewVoiceName: vi.fn(),
    setNewVoiceEngine: vi.fn(),
    setNewVoiceSamples: vi.fn(),
    setNewVoiceVoiceId: vi.fn(),
    setNewVariantVoiceId: vi.fn(),
    setExpandedVoiceId: vi.fn(),
    setIsAddingVariantModal: vi.fn(),
    setIsAddVariantModalOpen: vi.fn(),
    setAddVariantSpeaker: vi.fn(),
    setNewVariantNameModal: vi.fn(),
    setNewVariantEngine: vi.fn(),
    handleRequestConfirm: vi.fn(),
    ...over,
});

describe('useVoicesTabActions', () => {
    let calls: Array<[string, any]>;
    beforeEach(() => {
        calls = [];
        vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
            calls.push([url, init]);
            return { ok: true, json: async () => ({ id: 'new-id', name: 'Aria - V2' }) };
        }));
    });

    const setup = (state: any, engines = [xtts, eleven]) => {
        const management = {
            fetchSpeakers: vi.fn().mockResolvedValue(undefined),
            // Real handleUpdateEngine posts /engine; mirror only that network call.
            handleUpdateEngine: vi.fn(async (name: string, engine: string) => {
                await fetch(`/api/speaker-profiles/${encodeURIComponent(name)}/engine`, { method: 'POST', body: new URLSearchParams({ engine }) });
                return true;
            }),
            formatError: vi.fn(),
        };
        const onRefresh = vi.fn();
        const { result } = renderHook(() => useVoicesTabActions({ state, management, onRefresh, engines, allVoices: [] }));
        return { result, management, onRefresh };
    };

    it('persists the engine even when it is the first ready engine', async () => {
        const { result, management } = setup(makeState({ newVoiceEngine: 'xtts' }));
        await act(async () => { await result.current.handleCreateVoice(); });
        expect(management.handleUpdateEngine).toHaveBeenCalledWith('Aria', 'xtts');
        expect(calls.some(([u]) => u === '/api/speaker-profiles/Aria/engine')).toBe(true);
    });

    describe('exporting a voice', () => {
        const exportState = () => makeState({ exportVoiceName: 'Aria', includeSourceWavs: true, setExportVoiceName: vi.fn(), setIncludeSourceWavs: vi.fn() });
        const toasts: any[] = [];
        const onToast = (e: Event) => { toasts.push((e as CustomEvent).detail); };
        beforeEach(() => { toasts.length = 0; window.addEventListener(APP_TOAST_EVENT, onToast); });
        afterEach(() => window.removeEventListener(APP_TOAST_EVENT, onToast));

        it('shows the reason in a notice when the voice is not ready, and opens no tab', async () => {
            const open = vi.spyOn(window, 'open').mockReturnValue(null);
            vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'error', message: 'Fill in Age under About, then export this voice.' }), { status: 400 })));
            const { result } = setup(exportState());
            await act(async () => { await result.current.handleConfirmExportVoice(); });
            expect(toasts).toEqual([expect.objectContaining({ message: "Couldn't export Aria", tone: 'error', detail: 'Fill in Age under About, then export this voice.' })]);
            expect(open).not.toHaveBeenCalled();
        });

        it('downloads the file, with the recordings when asked', async () => {
            const fetchMock = vi.fn(async () => new Response('zip', { status: 200 }));
            vi.stubGlobal('fetch', fetchMock);
            URL.createObjectURL = vi.fn(() => 'blob:x');
            URL.revokeObjectURL = vi.fn();
            const names: string[] = [];
            vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
            const { result } = setup(exportState());
            await act(async () => { await result.current.handleConfirmExportVoice(); });
            expect(fetchMock).toHaveBeenCalledWith('/api/voices/Aria/bundle/download?include_source_wavs=true');
            expect(names).toEqual(['Aria.voice.zip']);
            expect(toasts).toEqual([]);
        });
    });

    it('refreshes the list after creating a voice', async () => {
        const { result, onRefresh, management } = setup(makeState());
        await act(async () => { await result.current.handleCreateVoice(); });
        expect(onRefresh).toHaveBeenCalled();
        expect(management.fetchSpeakers).toHaveBeenCalled();
    });

    it('saves the chosen stock voice via voice-asset-id after the engine', async () => {
        const { result } = setup(makeState({ newVoiceEngine: 'elevenlabs', newVoiceVoiceId: 'v-123' }));
        await act(async () => { await result.current.handleCreateVoice(); });
        const urls = calls.map(([u]) => u);
        expect(urls.indexOf('/api/speaker-profiles/Aria/engine')).toBeGreaterThan(-1);
        const idx = urls.indexOf('/api/speaker-profiles/Aria/voice-asset-id');
        expect(idx).toBeGreaterThan(urls.indexOf('/api/speaker-profiles/Aria/engine'));
        expect(String(calls[idx][1].body)).toBe('voice_id=v-123');
    });

    it('does not save a voice id for an engine without stock voices', async () => {
        const { result } = setup(makeState({ newVoiceEngine: 'xtts', newVoiceVoiceId: 'stale' }));
        await act(async () => { await result.current.handleCreateVoice(); });
        expect(calls.some(([u]) => u.endsWith('/voice-asset-id'))).toBe(false);
    });

    it('add variant saves the chosen voice id on the returned profile name', async () => {
        const { result } = setup(makeState({ newVariantVoiceId: 'v-9' }));
        await act(async () => { await result.current.handleAddVariant(); });
        const hit = calls.find(([u]) => u.endsWith('/voice-asset-id'));
        expect(hit?.[0]).toBe(`/api/speaker-profiles/${encodeURIComponent('Aria - V2')}/voice-asset-id`);
        expect(String(hit?.[1].body)).toBe('voice_id=v-9');
    });

    it('uses the profile name the server returns when it differs from the typed name', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
            calls.push([url, init]);
            return { ok: true, json: async () => ({ id: 'new-id', profile_name: 'Aria_1' }) };
        }));
        const { result, management } = setup(makeState({ newVoiceEngine: 'elevenlabs', newVoiceVoiceId: 'v-1' }));
        await act(async () => { await result.current.handleCreateVoice(); });
        expect(management.handleUpdateEngine).toHaveBeenCalledWith('Aria_1', 'elevenlabs');
        expect(calls.some(([u]) => u === '/api/speaker-profiles/Aria_1/voice-asset-id')).toBe(true);
    });

    it('tells the user when saving the chosen voice fails', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
            calls.push([url, init]);
            const ok = !url.endsWith('/voice-asset-id');
            return { ok, status: ok ? 200 : 400, json: async () => ({ id: 'new-id' }), text: async () => '' };
        }));
        const state = makeState({ newVoiceEngine: 'elevenlabs', newVoiceVoiceId: 'v-1' });
        const { result } = setup(state);
        await act(async () => { await result.current.handleCreateVoice(); });
        expect(state.handleRequestConfirm).toHaveBeenCalledWith(expect.objectContaining({ isAlert: true, message: expect.stringContaining('the chosen voice') }));
    });

    it('tells the user when creating the voice fails', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 400, text: async () => 'bad name' })));
        const state = makeState();
        const { result } = setup(state);
        await act(async () => { await result.current.handleCreateVoice(); });
        expect(state.handleRequestConfirm).toHaveBeenCalledWith(expect.objectContaining({ isAlert: true }));
    });

    it('does not upload samples for a stock-voice engine', async () => {
        const f = new File(['x'], 'a.mp3');
        const { result } = setup(makeState({ newVoiceEngine: 'elevenlabs', newVoiceSamples: [f] }));
        await act(async () => { await result.current.handleCreateVoice(); });
        expect(calls.some(([u]) => u.endsWith('/samples/upload'))).toBe(false);
    });
});
