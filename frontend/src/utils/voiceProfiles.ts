import type { SpeakerProfile, Speaker, TtsEngine, VoiceEngine, Character } from '@/types';
import { engineWaitReason, unusableVoiceWord, voiceEngineEntry } from '@/utils/firstStart';

export interface VoiceOption {
    id: string;
    name: string;
    value: string;
    is_speaker: boolean;
    disabled?: boolean;
    disabled_reason?: string;
    /** Why, in a few words shown under the name. */
    disabled_label?: string;
    /** The engine whose first check this voice is waiting on. */
    waiting_on?: string;
    character_name?: string;
    character_color?: string;
    character_id?: string;
    profile_name?: string;
    /** The voice's saved sample, when it has one. */
    preview_url?: string | null;
}

export function getDefaultEngineId(engines?: TtsEngine[]): VoiceEngine {
    if (!engines || engines.length === 0) return '';
    return engines.find(e => e.enabled && e.status === 'ready')?.engine_id || '';
}

export function getVoiceProfileEngine(profile?: Pick<SpeakerProfile, 'engine'> | null): VoiceEngine | null {
    const engine = typeof profile?.engine === 'string' ? profile.engine.trim().toLowerCase() : '';
    return engine || null;
}

export function formatVoiceEngineLabel(engine?: string | null): string {
    const normalized = (engine || '').trim();
    if (!normalized) return 'Unavailable';
    // If it's a known short ID that should be uppercase, handle it generically or just capitalize
    if (normalized.length <= 4) return normalized.toUpperCase();
    return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

export function getVariantDisplayName(profile?: Pick<SpeakerProfile, 'name' | 'variant_name'> | null): string {
    if (!profile) return 'Default';
    if (profile.variant_name) return profile.variant_name;
    const profileName = typeof profile.name === 'string' ? profile.name : '';
    if (profileName.includes(' - ')) {
        return profileName.split(' - ').slice(1).join(' - ').trim() || 'Default';
    }
    return 'Default';
}

/**
 * Whether a profile is its own speaker's default variant (the base profile,
 * named without " - <variant>"). This is per speaker: the API's `is_default`
 * means "the app-wide default voice", a different question that
 * getDefaultVoiceProfileName asks first.
 */
export function isDefaultVoiceProfile(profile?: Pick<SpeakerProfile, 'name' | 'variant_name'> | null): boolean {
    if (!profile) return false;
    const profileName = typeof profile.name === 'string' ? profile.name : '';
    return profile.variant_name === 'Default' || !profileName.includes(' - ');
}

/**
 * The variant that stands for a voice in lists and status rows: the one
 * marked as the voice's default variant, else its base profile, else the first.
 */
export function getVoiceDefaultProfile(profiles: SpeakerProfile[]): SpeakerProfile | undefined {
    return profiles.find(p => p.is_variant_default) ?? profiles.find(p => isDefaultVoiceProfile(p)) ?? profiles[0];
}

function isAppDefaultVoiceProfile(profile: Pick<SpeakerProfile, 'is_default'>): boolean {
    return Boolean(profile.is_default);
}

/**
 * The voice a book speaks with when its own is unset: the book's stored voice,
 * then the app-wide default speaker profile, else nothing (never a guess from
 * the profile list). Every screen that shows or uses the book default goes
 * through this one rule.
 */
export function resolveBookDefaultVoice(
    projectVoice?: string | null,
    globalDefault?: string | null,
): string {
    return (projectVoice || '').trim() || (globalDefault || '').trim() || '';
}

export function getDefaultVoiceProfileName(profiles: SpeakerProfile[], engines?: TtsEngine[]): string | null {
    if (engines && engines.length > 0) {
        const selectable = profiles.filter(p => isVoiceProfileSelectable(p, engines));
        return (
            selectable.find(isAppDefaultVoiceProfile)?.name ||
            selectable.find(isDefaultVoiceProfile)?.name ||
            selectable[0]?.name ||
            null
        );
    }
    return (
        profiles.find(isAppDefaultVoiceProfile)?.name ||
        profiles.find(isDefaultVoiceProfile)?.name ||
        profiles[0]?.name ||
        null
    );
}

export function isVoiceProfileSelectable(profile: SpeakerProfile, engines?: TtsEngine[]): boolean {
    let engineId = getVoiceProfileEngine(profile);
    if (!engineId) {
        engineId = getDefaultEngineId(engines);
    }
    if (!engines) {
        return false;
    }
    const matchingEngine = engines.find(engine => engine.engine_id === engineId);
    if (!matchingEngine) {
        return false;
    }
    return Boolean(matchingEngine.enabled && matchingEngine.status === 'ready');
}

/** Why none of a voice's variants can speak, from the engine of its default one. */
export function blockedVoiceWord(voice: { profiles: SpeakerProfile[] }, engines?: TtsEngine[]): string {
    if (!engines?.length) return 'Engine off';
    return unusableVoiceWord(voiceEngineEntry(getVoiceProfileEngine(getVoiceDefaultProfile(voice.profiles)), engines));
}

/** The words a picker shows for a voice it can't use; nothing while the list itself is loading. */
function unusableWords(selectable: boolean, engine: TtsEngine | undefined, engines?: TtsEngine[]) {
    if (selectable || !engines?.length) return {};
    if (engine?.first_start?.state === 'checking') return { waiting_on: engine.display_name };
    return { disabled_label: unusableVoiceWord(engine) };
}

export function buildVoiceOptions(
    speakerProfiles: SpeakerProfile[],
    speakers: Speaker[],
    engines?: TtsEngine[],
    characters?: Character[]
): VoiceOption[] {
    const speakerMap = new Map(speakers.map(speaker => [speaker.id, speaker]));
    const groupedProfiles = new Map<string, SpeakerProfile[]>();

    for (const profile of speakerProfiles || []) {
        const speakerId = profile.speaker_id || '';
        if (!speakerId) continue;
        const group = groupedProfiles.get(speakerId) || [];
        group.push(profile);
        groupedProfiles.set(speakerId, group);
    }

    const speakerOptions: VoiceOption[] = [];
    for (const [speakerId, profiles] of groupedProfiles.entries()) {
        const speaker = speakerMap.get(speakerId);
        if (!speaker) continue;
        const sortedProfiles = [...profiles].sort((a, b) => a.name.localeCompare(b.name));
        const multiProfile = sortedProfiles.length > 1;

        for (const profile of sortedProfiles) {
            const variant = getVariantDisplayName(profile);
            const engineId = getVoiceProfileEngine(profile);
            const engineLabel = formatVoiceEngineLabel(engineId);
            const sameVariantCount = sortedProfiles.filter(p => getVariantDisplayName(p) === variant).length;

            let label = speaker.name;
            if (multiProfile) {
                if (variant !== 'Default') {
                    label = `${speaker.name} - ${variant}`;
                }
            }

            const selectable = isVoiceProfileSelectable(profile, engines);
            const statuses: string[] = [];
            if (multiProfile && (sameVariantCount > 1)) {
                statuses.push(engineLabel);
            }

            if (statuses.length > 0) {
                label = `${label} (${statuses.join(', ')})`;
            }

            const matchingEngine = voiceEngineEntry(engineId, engines);
            const finalEngineId = engineId || matchingEngine?.engine_id || '';
            let disabledReason = '';
            if (!selectable) {
                const finalEngineLabel = formatVoiceEngineLabel(finalEngineId);
                const waiting = engineWaitReason(matchingEngine);
                if (!matchingEngine) {
                    disabledReason = `Engine ${finalEngineId} not found`;
                } else if (waiting) {
                    disabledReason = waiting;
                } else if (!matchingEngine.enabled) {
                    disabledReason = `Engine ${finalEngineLabel} is disabled`;
                } else {
                    disabledReason = `Engine ${finalEngineLabel} is ${matchingEngine.status.replace('_', ' ')}`;
                }
            }

            speakerOptions.push({
                id: `${speakerId}-${profile.name}`,
                name: label,
                value: profile.name,
                is_speaker: true,
                disabled: !selectable,
                disabled_reason: disabledReason,
                ...unusableWords(selectable, matchingEngine, engines),
                preview_url: profile.preview_url ?? null,
            });
        }
    }

    const orphanOptions: VoiceOption[] = (speakerProfiles || [])
        .filter(profile => !profile.speaker_id || !speakerMap.has(profile.speaker_id))
        .map(profile => {
            const selectable = isVoiceProfileSelectable(profile, engines);
            const label = profile.name;

            const engineId = getVoiceProfileEngine(profile);
            const matchingEngine = voiceEngineEntry(engineId, engines);
            const finalEngineId = engineId || matchingEngine?.engine_id || '';
            let disabledReason = '';
            if (!selectable) {
                const finalEngineLabel = formatVoiceEngineLabel(finalEngineId);
                const waiting = engineWaitReason(matchingEngine);
                if (!matchingEngine) {
                    disabledReason = `Engine ${finalEngineId} not found`;
                } else if (waiting) {
                    disabledReason = waiting;
                } else if (!matchingEngine.enabled) {
                    disabledReason = `Engine ${finalEngineLabel} is disabled`;
                } else {
                    disabledReason = `Engine ${finalEngineLabel} is ${matchingEngine.status.replace('_', ' ')}`;
                }
            }

            return {
                id: `unassigned-${profile.name}`,
                name: label,
                value: profile.name,
                is_speaker: false,
                disabled: !selectable,
                disabled_reason: disabledReason,
                ...unusableWords(selectable, matchingEngine, engines),
                preview_url: profile.preview_url ?? null,
            };
        });

    if (!characters || characters.length === 0) {
        return [...speakerOptions, ...orphanOptions];
    }

    // Map profiles to characters for label generation
    const profileToCharacters = new Map<string, Character[]>();
    for (const char of characters) {
        if (char.speaker_profile_name) {
            const list = profileToCharacters.get(char.speaker_profile_name) || [];
            list.push(char);
            profileToCharacters.set(char.speaker_profile_name, list);
        }
    }

    const assigned: VoiceOption[] = [];
    const others: VoiceOption[] = [];

    const processOption = (opt: VoiceOption) => {
        const assignedChars = profileToCharacters.get(opt.value);
        if (assignedChars && assignedChars.length > 0) {
            const charNames = assignedChars.map(c => c.name).join(' & ');
            const charColor = assignedChars[0].color;

            // For assigned voices, use character name as primary label.
            opt.name = charNames;
            opt.character_name = charNames;
            opt.character_color = charColor;
            opt.character_id = assignedChars[0]?.id;
            opt.profile_name = opt.value;
            assigned.push(opt);
        } else {
            others.push(opt);
        }
    };

    speakerOptions.forEach(processOption);
    orphanOptions.forEach(processOption);

    if (assigned.length === 0) {
        return others;
    }

    if (others.length === 0) {
        return assigned;
    }

    return [
        ...assigned,
        {
            id: 'separator-line',
            name: '────────────────────',
            value: '',
            is_speaker: false,
            disabled: true,
        },
        ...others
    ];
}

export function getVoiceOptionLabel(
    value: string | null | undefined,
    speakerProfiles: SpeakerProfile[],
    speakers: Speaker[],
    engines?: TtsEngine[],
    characters?: Character[],
): string | null {
    const targetValue = (value || '').trim();
    if (!targetValue) return null;

    // Check all profiles, including filtered ones
    const profile = speakerProfiles.find(p => p.name === targetValue);
    if (profile) {
        const match = buildVoiceOptions(speakerProfiles, speakers, engines, characters).find(option => option.value === targetValue);

        if (match) return match.name;
        const labelMatch = buildVoiceOptions(speakerProfiles, speakers, engines).find(option => option.name === targetValue);
        if (labelMatch) return labelMatch.name;

        return targetValue;
    }

    return targetValue;
}

/** The three registers the Cast variation switch offers. */
export type VariantBucket = 'natural' | 'whisper' | 'urgent';

/**
 * Which variation slot a recorded voice variant fills. The base voice (no
 * variant name, or "Default") is Natural. A variant with any other name maps
 * to no slot and is not reachable from the switch.
 */
export function normalizeVariantBucket(profile: Pick<SpeakerProfile, 'name' | 'variant_name'>): VariantBucket | null {
    const raw = (profile.variant_name ?? (profile.name?.includes(' - ') ? profile.name.split(' - ').slice(1).join(' - ') : '')).trim().toLowerCase();
    if (raw === '' || raw === 'default' || raw === 'natural') return 'natural';
    if (raw === 'whisper') return 'whisper';
    if (raw === 'urgent') return 'urgent';
    return null;
}
