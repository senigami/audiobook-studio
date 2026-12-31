import React from 'react';
import { ChevronRight } from 'lucide-react';
import type { SpeakerProfile, TtsEngine } from '@/types';
import { StatusCapsule, type StatusCapsuleTone } from '@/components/ui/StatusCapsule';
import { getDefaultEngineId, getVariantDisplayName, getVoiceDefaultProfile, getVoiceProfileEngine } from '@/utils/voiceProfiles';
import { firstStartEngine, unusableVoiceWord } from '@/utils/firstStart';

interface VoiceSoundSectionProps {
    profiles: SpeakerProfile[];
    engines: TtsEngine[];
    onOpenEngines: () => void;
    /** Scrolls to the variant editor, which holds samples and variants. */
    onOpenVariants: () => void;
}

/** The engine row's capsule: from the engine's own state, never its id. */
export function engineStatus(engineId: string, engine: TtsEngine | undefined): { label: string; tone: StatusCapsuleTone } {
    if (engine?.first_start) return { label: unusableVoiceWord(engine), tone: engine.first_start.state === 'checking' ? 'neutral' : 'warning' };
    // No engine named and none on to fall back to.
    if (!engineId) return { label: 'Off', tone: 'warning' };
    if (!engine) return { label: 'Not installed', tone: 'error' };
    if (engine.enabled && engine.status === 'ready') return { label: 'On', tone: 'success' };
    const word = unusableVoiceWord(engine);
    if (word === 'Needs a key') return { label: word, tone: 'warning' };
    if (!engine.enabled) return { label: 'Off', tone: 'warning' };
    return { label: 'Not ready', tone: 'warning' };
}

/**
 * The Sound group near the top of the voice editor (M4, #548): which engine
 * speaks the voice and whether it is on, then how many recordings and
 * variants it has. Engine opens the Engines page; Samples and Variants move
 * to the variant editor below.
 */
export const VoiceSoundSection: React.FC<VoiceSoundSectionProps> = ({ profiles, engines, onOpenEngines, onOpenVariants }) => {
    const speaking = getVoiceDefaultProfile(profiles);
    const namedEngineId = getVoiceProfileEngine(speaking);
    const starting = firstStartEngine(engines);
    const engineId = namedEngineId || getDefaultEngineId(engines) || starting?.engine_id || '';
    const engine = engines.find(e => e.engine_id === engineId);
    const status = engineStatus(engineId, engine);
    const recordings = profiles.reduce((sum, p) => sum + (p.wav_count ?? p.samples?.length ?? 0), 0);
    const variantNames = profiles.map(p => getVariantDisplayName(p));
    const engineName = engine?.display_name || engineId || 'No engine is on';
    const recordingsText = recordings === 0 ? 'No recordings yet' : recordings === 1 ? '1 recording' : `${recordings} recordings`;
    const variantsText = variantNames.length > 0 ? variantNames.join(', ') : 'None yet';

    return (
        <>
            <h3 className="inset-heading">Sound</h3>
            <div className="inset-group">
                <button type="button" className="inset-nav-row" onClick={onOpenEngines} aria-label={`Engine, ${engineName}, ${status.label}`}>
                    <span className="inset-nav-row__text">
                        <span className="inset-nav-row__title">Engine</span>
                        <span className="inset-nav-row__sub">{engineName}</span>
                    </span>
                    
                    <StatusCapsule tone={status.tone} testId="voice-engine-status">{status.label}</StatusCapsule>
                    <ChevronRight size={16} aria-hidden="true" className="inset-nav-row__chevron" />
                </button>
                <button type="button" className="inset-nav-row" onClick={onOpenVariants} aria-label={`Samples, ${recordingsText}`}>
                    <span className="inset-nav-row__text">
                        <span className="inset-nav-row__title">Samples</span>
                        <span className="inset-nav-row__sub">{recordingsText}</span>
                    </span>
                    <ChevronRight size={16} aria-hidden="true" className="inset-nav-row__chevron" />
                </button>
                <button type="button" className="inset-nav-row" onClick={onOpenVariants} aria-label={`Variants, ${variantsText}`}>
                    <span className="inset-nav-row__text">
                        <span className="inset-nav-row__title">Variants</span>
                        <span className="inset-nav-row__sub">{variantsText}</span>
                    </span>
                    <ChevronRight size={16} aria-hidden="true" className="inset-nav-row__chevron" />
                </button>
            </div>
        </>
    );
};
