import React, { useState } from 'react';
import { CircleAlert, Loader2 } from 'lucide-react';
import type { TtsEngine } from '@/types';
import type { VoiceGroup } from '@/hooks/useVoicesData';
import { getVoiceDefaultProfile, getVoiceProfileEngine } from '@/utils/voiceProfiles';
import { summarizeNoEngine } from '@/pages/Engines/components/engineStatus';
import { canTurnOn } from '@/utils/engineVerification';
import { FirstStartNote } from '@/components/FirstStartNote';
import { firstStartEngine } from '@/utils/firstStart';

export type BlockedVoicesFix =
    | { kind: 'turn-on'; engineId: string; label: string }
    | { kind: 'open-engines'; label: string };

export interface BlockedVoicesSummary {
    title: string;
    detail: string;
    fix: BlockedVoicesFix;
}

/** The engine a voice names: its default variant's (null when it names none). */
function voiceEngineId(voice: VoiceGroup): string | null {
    const profile = getVoiceDefaultProfile(voice.profiles);
    return getVoiceProfileEngine(profile) ?? null;
}

/**
 * One sentence for why these voices can't speak, and the one fix (M4, #547).
 * Engine ids are only looked up, never compared to a known name: the copy
 * comes from each engine's own display name and status.
 */
export function summarizeBlockedVoices(blocked: VoiceGroup[], engines: TtsEngine[]): BlockedVoicesSummary | null {
    if (blocked.length === 0) return null;
    const one = blocked.length === 1;
    const title = one ? "1 voice can't speak yet" : `${blocked.length} voices can't speak yet`;
    const they = one ? 'It uses' : 'They use';
    const them = one ? 'it' : 'them';
    const openEngines: BlockedVoicesFix = { kind: 'open-engines', label: 'Open Engines' };

    // A voice that names no engine speaks with the first engine that is on,
    // so turning on the one engine the others name fixes it too.
    const named = new Set(blocked.map(voiceEngineId).filter((id): id is string => id !== null));
    if (named.size === 0) {
        const switchable = engines.filter(canTurnOn);
        const only = switchable.length === 1 ? switchable[0] : null;
        return {
            title,
            detail: `No engine is on, so ${one ? 'it has' : 'they have'} nothing to speak with. ${only ? `Turn on ${only.display_name || only.engine_id} to use ${them}.` : 'Turn one on in Engines.'}`,
            fix: only
                ? { kind: 'turn-on', engineId: only.engine_id, label: `Turn on ${only.display_name || only.engine_id}` }
                : openEngines,
        };
    }
    if (named.size === 1) {
        const [id] = [...named];
        const engine = engines.find(e => e.engine_id === id);
        if (engine) {
            const name = engine.display_name || id;
            if (canTurnOn(engine)) {
                return {
                    title,
                    detail: `${they} ${name}, which is turned off. Turn it on to preview and render with ${them}.`,
                    fix: { kind: 'turn-on', engineId: engine.engine_id, label: `Turn on ${name}` },
                };
            }
            return {
                title,
                detail: `${they} ${name}, which isn't ready yet. Finish setting it up in Engines.`,
                fix: openEngines,
            };
        }
    }
    return {
        title,
        detail: one
            ? 'Its engine is off or not installed. Turn it on in Engines.'
            : 'Their engines are off or not installed. Turn them on in Engines.',
        fix: openEngines,
    };
}

/**
 * The engine on its first check, when a voice here waits on it. Its rows say so,
 * so the banner does too; rows blocked by something else carry their own reason.
 */
function blockedFirstStartEngine(blocked: VoiceGroup[], engines: TtsEngine[]): TtsEngine | null {
    const starting = firstStartEngine(engines);
    if (!starting) return null;
    return blocked.some(voice => [null, starting.engine_id].includes(voiceEngineId(voice))) ? starting : null;
}

interface VoicesBlockedBannerProps {
    blockedVoices: VoiceGroup[];
    engines: TtsEngine[];
    /** Turns the engine on; resolves when the engine list is fresh again. */
    onTurnOnEngine: (engineId: string) => Promise<void>;
    onOpenEngines: () => void;
}

/**
 * One banner that names why voices can't speak and offers the fix, instead of
 * hiding those voices behind a "Disabled" filter (M4, #547).
 */
export const VoicesBlockedBanner: React.FC<VoicesBlockedBannerProps> = ({
    blockedVoices,
    engines,
    onTurnOnEngine,
    onOpenEngines,
}) => {
    const [busy, setBusy] = useState(false);
    const summary = summarizeBlockedVoices(blockedVoices, engines);
    if (!summary) return null;
    const waiting = blockedFirstStartEngine(blockedVoices, engines);
    if (waiting) return <div className="voices-blocked-wait"><FirstStartNote engine={waiting} othersSpeak={!summarizeNoEngine(engines)} /></div>;
    const { fix } = summary;

    const handleFix = async () => {
        if (fix.kind === 'open-engines') {
            onOpenEngines();
            return;
        }
        setBusy(true);
        try {
            await onTurnOnEngine(fix.engineId);
        } finally {
            setBusy(false);
        }
    };

    return (
        <section className="voices-blocked" aria-label={summary.title} data-testid="voices-blocked-banner">
            <CircleAlert size={16} aria-hidden="true" className="voices-blocked__icon" />
            <div className="voices-blocked__text" role="status">
                <strong>{summary.title}</strong>
                <span>{summary.detail}</span>
            </div>
            <button type="button" className="btn-glass voices-blocked__fix" onClick={handleFix} disabled={busy}>
                {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                {fix.label}
            </button>
        </section>
    );
};
