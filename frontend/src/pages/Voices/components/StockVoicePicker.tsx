import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Pause, Play } from 'lucide-react';
import { api } from '@/api';
import { usePlayerBus, loadAndPlay, pause } from '@/store/playerBus';
import { GlassInput } from '@/components/forms/GlassInput';

export interface StockVoice {
    id: string;
    name: string;
    labels: Record<string, string>;
    preview_url: string | null;
    category: string;
}

interface StockVoicePickerProps {
    engineId: string;
    /** The saved voice asset id (a picked voice or a pasted one). */
    value: string;
    onChange: (voiceId: string) => void;
}

const describe = (voice: StockVoice): string =>
    Object.values(voice.labels).filter(Boolean).join(', ');

/**
 * Searchable list of the voices an engine offers (engines declaring the
 * `stock_voices` feature), with a preview button per voice. A pasted id stays
 * possible: a voice outside the list (a shared or cloned voice) is still a valid id.
 */
export const StockVoicePicker: React.FC<StockVoicePickerProps> = ({ engineId, value, onChange }) => {
    const [voices, setVoices] = useState<StockVoice[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [search, setSearch] = useState('');
    const bus = usePlayerBus();

    useEffect(() => {
        let cancelled = false;
        setVoices(null);
        setError(null);
        api.fetchEngineVoices(engineId)
            .then((data) => { if (!cancelled) setVoices(data.voices ?? []); })
            .catch((err: Error) => { if (!cancelled) setError(err.message || 'Could not load voices.'); });
        return () => { cancelled = true; };
    }, [engineId]);

    const shown = useMemo(() => {
        const needle = search.trim().toLowerCase();
        if (!voices || !needle) return voices ?? [];
        return voices.filter((v) => `${v.name} ${describe(v)} ${v.category}`.toLowerCase().includes(needle));
    }, [voices, search]);

    const togglePreview = (voice: StockVoice) => {
        if (!voice.preview_url) return;
        const playingThis = bus.scope === 'preview' && bus.audioUrl === voice.preview_url && bus.playing;
        if (playingThis) {
            pause();
            return;
        }
        loadAndPlay({ scope: 'preview', title: voice.name, subtitle: 'Voice preview', audioUrl: voice.preview_url });
    };

    return (
        <div className="stock-voice-picker">
            <GlassInput
                aria-label="Search voices"
                placeholder="Search voices by name or accent"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
            />

            {voices === null && !error && (
                <div className="stock-voice-picker__note"><Loader2 className="animate-spin" size={14} /> Loading voices...</div>
            )}
            {error && <div className="stock-voice-picker__note stock-voice-picker__note--error" role="alert">{error}</div>}
            {voices !== null && voices.length === 0 && (
                <div className="stock-voice-picker__note">This engine returned no voices.</div>
            )}
            {voices !== null && voices.length > 0 && shown.length === 0 && (
                <div className="stock-voice-picker__note">No voices match your search.</div>
            )}

            {shown.length > 0 && (
                <div role="listbox" aria-label="Voices" className="stock-voice-picker__list">
                    {shown.map((voice) => {
                        const selected = voice.id === value;
                        const playingThis = Boolean(voice.preview_url) && bus.scope === 'preview' && bus.audioUrl === voice.preview_url && bus.playing;
                        return (
                            <div key={voice.id} className={`stock-voice-picker__row${selected ? ' stock-voice-picker__row--selected' : ''}`}>
                                <div
                                    role="option"
                                    aria-selected={selected}
                                    tabIndex={0}
                                    className="stock-voice-picker__choice"
                                    onClick={() => onChange(voice.id)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            onChange(voice.id);
                                        }
                                    }}
                                >
                                    <span className="stock-voice-picker__name">{voice.name}</span>
                                    {describe(voice) && <span className="stock-voice-picker__labels">{describe(voice)}</span>}
                                </div>
                                {voice.preview_url && (
                                    <button
                                        type="button"
                                        className="btn-glass script-editor-btn-compact"
                                        aria-label={`${playingThis ? 'Pause' : 'Play'} preview of ${voice.name}`}
                                        onClick={() => togglePreview(voice)}
                                    >
                                        {playingThis ? <Pause size={14} /> : <Play size={14} />}
                                    </button>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            <div className="script-editor-field-group">
                <label className="voice-field-label" htmlFor="stock-voice-id">OR PASTE A VOICE ID</label>
                <GlassInput
                    id="stock-voice-id"
                    aria-label="Voice id"
                    placeholder="A voice id from the engine's site"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                />
            </div>
        </div>
    );
};
