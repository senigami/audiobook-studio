import { useMemo, useCallback } from 'react';
import type { Speaker, SpeakerProfile, VoiceEngine, TtsEngine, VoiceMetadata } from '@/types';
import { formatVoiceEngineLabel, getVariantDisplayName, getVoiceProfileEngine, blockedVoiceWord } from '@/utils/voiceProfiles';

/** One voice in the list: a speaker and its variant profiles. */
/** The filter's name: the one reason every blocked voice shares, else a general one. */
function sharedWord(voices: Array<{ profiles: SpeakerProfile[] }>, engines: TtsEngine[]): string {
    const words = new Set(voices.map(voice => blockedVoiceWord(voice, engines)));
    return words.size === 1 ? [...words][0] : "Can't speak";
}

export interface VoiceGroup {
    id: string;
    name: string;
    profiles: SpeakerProfile[];
    isUnassigned?: boolean;
    /** False when no variant's engine is on and ready. */
    canSpeak: boolean;
}

interface UseVoicesDataProps {
    speakers: Speaker[];
    activeSpeakerProfiles: SpeakerProfile[];
    disabledSpeakerProfiles: SpeakerProfile[];
    engines: TtsEngine[];
    searchQuery: string;
    engineFilter: 'all' | 'disabled' | VoiceEngine;
    exportVoiceName: string | null;
    voiceMetadataMap?: Map<string, VoiceMetadata>;
    classFilter?: string[];
    genderFilter?: string[];
    ageFilter?: string[];
    tagFilter?: string[];
}

export function useVoicesData({
    speakers,
    activeSpeakerProfiles,
    disabledSpeakerProfiles,
    engines,
    searchQuery,
    engineFilter,
    exportVoiceName,
    voiceMetadataMap,
    classFilter = [],
    genderFilter = [],
    ageFilter = [],
    tagFilter = [],
}: UseVoicesDataProps) {
    const buildVoiceGroups = useCallback((profiles: SpeakerProfile[]): Array<Omit<VoiceGroup, 'canSpeak'>> => {
        const groupedVoices = (speakers || []).map(speaker => {
            const pList = profiles.filter(p => p.speaker_id === speaker.id);
            if (pList.length === 0) return null;
            return {
                id: speaker.id,
                name: speaker.name,
                profiles: pList
            };
        }).filter(Boolean) as Array<Omit<VoiceGroup, 'canSpeak'>>;

        const unassigned = profiles.filter(p => !p.speaker_id || !speakers.some(s => s.id === p.speaker_id));
        const unassignedGroups: Record<string, SpeakerProfile[]> = {};
        unassigned.forEach(p => {
            let groupKey = p.speaker_id || '';
            const looksLikeUuid = groupKey.length === 36 && groupKey.includes('-');
            if (!groupKey || looksLikeUuid) {
                groupKey = p.name.includes(' - ') ? p.name.split(' - ')[0] : p.name.split('_')[0];
            }
            if (!unassignedGroups[groupKey]) unassignedGroups[groupKey] = [];
            unassignedGroups[groupKey].push(p);
        });

        const unassignedVoices = Object.entries(unassignedGroups).map(([groupKey, groupedProfiles]) => ({
            id: `unassigned-${groupKey}`,
            name: groupKey,
            profiles: groupedProfiles,
            isUnassigned: true
        }));

        return [...groupedVoices, ...unassignedVoices];
    }, [speakers]);

    // "All" is every voice (#547): a voice whose engine is off stays in the
    // list with an "Engine off" capsule instead of vanishing behind a filter.
    // A voice can speak when any of its variants can.
    const voices = useMemo<VoiceGroup[]>(() => {
        const disabledNames = new Set(disabledSpeakerProfiles.map(p => p.name));
        return buildVoiceGroups([...activeSpeakerProfiles, ...disabledSpeakerProfiles]).map(group => ({
            ...group,
            canSpeak: group.profiles.some(p => !disabledNames.has(p.name)),
        }));
    }, [buildVoiceGroups, activeSpeakerProfiles, disabledSpeakerProfiles]);

    const blockedVoices = useMemo(() => voices.filter(v => !v.canSpeak), [voices]);

    const allVoices = voices;

    const exportVoiceOptions = useMemo(() => {
        const options = voices
            .filter(voice => !voice.isUnassigned)
            .map(voice => ({
                value: voice.name,
                label: voice.name
            }))
            .filter((option, index, self) => self.findIndex(candidate => candidate.value === option.value) === index);

        if (exportVoiceName && !options.some(option => option.value === exportVoiceName)) {
            options.unshift({
                value: exportVoiceName,
                label: exportVoiceName
            });
        }
        return options;
    }, [voices, exportVoiceName]);

    const filteredVoices = useMemo(() => {
        return voices.filter(v => {
            const query = searchQuery.toLowerCase();
            const meta = voiceMetadataMap?.get(v.id);
            const matchesSearch = query === '' || (
                v.name.toLowerCase().includes(query) ||
                v.profiles.some((p: SpeakerProfile) => getVariantDisplayName(p).toLowerCase().includes(query)) ||
                (meta?.description?.toLowerCase().includes(query) ?? false) ||
                (meta?.tags?.some(t => t.toLowerCase().includes(query)) ?? false)
            );
            const matchesEngine = engineFilter === 'all'
                || (engineFilter === 'disabled' ? !v.canSpeak : v.profiles.some((p: SpeakerProfile) => getVoiceProfileEngine(p) === engineFilter));
            const attrs = meta?.attributes;
            // OR-within-facet (any selected value in a facet matches), AND-across-facets
            // (search/engine/class/gender/age/tags must all match) — task 005.
            const matchesClass = classFilter.length === 0 || (attrs?.class ? classFilter.includes(attrs.class) : false);
            const matchesGender = genderFilter.length === 0 || (attrs?.gender ? genderFilter.includes(attrs.gender) : false);
            const matchesAge = ageFilter.length === 0 || (attrs?.age ? ageFilter.includes(attrs.age) : false);
            const matchesTags = tagFilter.length === 0 || (meta?.tags?.some(t => tagFilter.includes(t)) ?? false);
            return matchesSearch && matchesEngine && matchesClass && matchesGender && matchesAge && matchesTags;
        }).sort((a, b) => a.name.localeCompare(b.name));
    }, [voices, searchQuery, engineFilter, voiceMetadataMap, classFilter, genderFilter, ageFilter, tagFilter]);

    const engineFilterOptions = useMemo(() => {
        const engineCounts = voices.reduce((acc, voice) => {
            const ids = new Set(voice.profiles.map(p => getVoiceProfileEngine(p) || 'unknown'));
            ids.forEach(id => { acc[id] = (acc[id] || 0) + 1; });
            return acc;
        }, {} as Record<string, number>);

        return [
            // Counts voices (one row per voice group), not variant profiles.
            { key: 'all' as const, label: `All (${voices.length})` },
            ...engines.filter(e => e.enabled && e.status === 'ready').map(e => ({
                key: e.engine_id as VoiceEngine,
                label: `${e.display_name || formatVoiceEngineLabel(e.engine_id)} (${engineCounts[e.engine_id as VoiceEngine] || 0})`
            })),
            ...(blockedVoices.length > 0 ? [{ key: 'disabled' as const, label: `${sharedWord(blockedVoices, engines)} (${blockedVoices.length})` }] : [])
        ];
    }, [voices, blockedVoices, engines]);

    return {
        voices,
        blockedVoices,
        filteredVoices,
        engineFilterOptions,
        exportVoiceOptions,
        allVoices
    };
}
