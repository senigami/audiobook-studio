import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Loader2, Pause, Play } from 'lucide-react';
import { api } from '@/api';
import { usePlayerBus, loadAndPlay, pause } from '@/store/playerBus';
import { GlassInput } from '@/components/forms/GlassInput';
import { languageName } from '@/pages/VoiceLab/languageNames';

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

/** The voice's language tag from its labels; "" when it states none. */
const languageOf = (voice: StockVoice): string => {
    const tag = (voice.labels.language ?? '').trim().replace(/_/g, '-');
    try {
        return tag ? Intl.getCanonicalLocales(tag)[0] : '';
    } catch {
        return tag;
    }
};

const nameOf = (tag: string): string => (tag ? languageName(tag, 'standard') : 'Language not stated');

const describe = (voice: StockVoice): string =>
    Object.entries(voice.labels)
        .map(([key, label]) => (key === 'language' && label.trim() ? nameOf(languageOf(voice)) : label))
        .filter(Boolean)
        .join(', ');

/** Named languages first in name order, voices that state none last. */
const byName = (a: string, b: string): number =>
    Number(!a) - Number(!b) || nameOf(a).localeCompare(nameOf(b));

/** The saved voice's language, so it stays in view; else the browser's; else every language. */
const startingLanguage = (voices: StockVoice[], value: string): string => {
    const saved = voices.find((v) => v.id === value);
    if (saved) return languageOf(saved);
    const tags = voices.map(languageOf).filter(Boolean);
    const browser = navigator.language;
    return tags.find((t) => t === browser) ?? tags.find((t) => t === browser.split('-')[0]) ?? '';
};

/**
 * Searchable list of the voices an engine offers (engines declaring the
 * `stock_voices` feature), with a preview button per voice. A pasted id stays
 * possible: a voice outside the list (a shared or cloned voice) is still a valid id.
 */
export const StockVoicePicker: React.FC<StockVoicePickerProps> = ({ engineId, value, onChange }) => {
    const [voices, setVoices] = useState<StockVoice[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [search, setSearch] = useState('');
    const [language, setLanguage] = useState('');
    const bus = usePlayerBus();
    const ids = useId();
    const valueRef = useRef(value);
    useEffect(() => { valueRef.current = value; }, [value]);

    useEffect(() => {
        let cancelled = false;
        setVoices(null);
        setError(null);
        api.fetchEngineVoices(engineId)
            .then((data) => {
                if (cancelled) return;
                const list = data.voices ?? [];
                setLanguage(startingLanguage(list, valueRef.current));
                setVoices(list);
            })
            .catch((err: Error) => { if (!cancelled) setError(err.message || 'Could not load voices.'); });
        return () => { cancelled = true; };
    }, [engineId]);

    const languages = useMemo(
        () => [...new Set((voices ?? []).map(languageOf).filter(Boolean))].sort(byName),
        [voices],
    );

    const shown = useMemo(() => {
        const needle = search.trim().toLowerCase();
        return (voices ?? []).filter((v) =>
            (!language || languageOf(v) === language)
            && (!needle || `${v.name} ${describe(v)} ${v.category}`.toLowerCase().includes(needle)));
    }, [voices, search, language]);

    // One heading per language; a single unnamed group when no voice states one.
    const groups = useMemo(() => {
        if (languages.length === 0) return [{ tag: null, voices: shown }];
        return [...new Set(shown.map(languageOf))].sort(byName)
            .map((tag) => ({ tag, voices: shown.filter((v) => languageOf(v) === tag) }));
    }, [shown, languages]);

    const tabStop = (shown.find((v) => v.id === value) ?? groups[0]?.voices[0])?.id;

    const moveFocus = (e: React.KeyboardEvent<HTMLDivElement>) => {
        const options = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]'));
        const at = options.indexOf(e.target as HTMLElement);
        if (at < 0) return;
        const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: options.length - 1 }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        options[Math.min(Math.max(next, 0), options.length - 1)].focus();
    };

    const togglePreview = (voice: StockVoice) => {
        if (!voice.preview_url) return;
        const playingThis = bus.scope === 'preview' && bus.audioUrl === voice.preview_url && bus.playing;
        if (playingThis) {
            pause();
            return;
        }
        loadAndPlay({ scope: 'preview', title: voice.name, subtitle: 'Voice preview', audioUrl: voice.preview_url });
    };

    const renderRow = (voice: StockVoice) => {
        const selected = voice.id === value;
        const playingThis = Boolean(voice.preview_url) && bus.scope === 'preview' && bus.audioUrl === voice.preview_url && bus.playing;
        return (
            <div key={voice.id} className={`stock-voice-picker__row${selected ? ' stock-voice-picker__row--selected' : ''}`}>
                <div
                    role="option"
                    aria-selected={selected}
                    tabIndex={voice.id === tabStop ? 0 : -1}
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
    };

    return (
        <div className="stock-voice-picker">
            <GlassInput
                aria-label="Search voices"
                placeholder="Search voices by name or accent"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
            />

            {languages.length > 0 && (
                <div className="script-editor-field-group">
                    <label className="voice-field-label" htmlFor={`${ids}-language`}>Language</label>
                    <select
                        id={`${ids}-language`}
                        className="stock-voice-picker__language"
                        value={language}
                        onChange={(e) => setLanguage(e.target.value)}
                    >
                        <option value="">All languages</option>
                        {languages.map((tag) => <option key={tag} value={tag}>{nameOf(tag)}</option>)}
                    </select>
                </div>
            )}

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
                <div role="listbox" aria-label="Voices" className="stock-voice-picker__list" onKeyDown={moveFocus}>
                    {groups.map((group) => group.tag === null
                        ? group.voices.map(renderRow)
                        : (
                            <div key={group.tag} role="group" aria-labelledby={`${ids}-${group.tag}`} className="stock-voice-picker__group">
                                <div id={`${ids}-${group.tag}`} role="presentation" className="stock-voice-picker__heading">{nameOf(group.tag)}</div>
                                {group.voices.map(renderRow)}
                            </div>
                        ))}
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
