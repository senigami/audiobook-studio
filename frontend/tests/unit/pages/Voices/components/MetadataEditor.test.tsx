/**
 * MetadataEditor.test.tsx
 *
 * Facet filtering in useVoicesData. The metadata editor's own tests live
 * with it (VoiceAboutForm.test.tsx); icon upload is in
 * VoiceDetailHeader.test.tsx.
 */

import { describe, it, expect } from 'vitest';

describe('useVoicesData facet filtering', () => {
    it('filters by classFilter and returns only matching voices', async () => {
        const { useVoicesData } = await import('@/hooks/useVoicesData');
        const { renderHook } = await import('@testing-library/react');
        type VoiceMetadata = import('@/types').VoiceMetadata;

        const humanMeta: VoiceMetadata = { id: 'v1', name: 'Voice A', is_untagged: false, attributes: { class: 'human' } };
        const creatureMeta: VoiceMetadata = { id: 'v2', name: 'Voice B', is_untagged: false, attributes: { class: 'creature' } };

        const metadataMap = new Map<string, VoiceMetadata>([
            ['v1', humanMeta],
            ['v2', creatureMeta],
        ]);

        const profiles = [
            { name: 'p1', wav_count: 1, speed: 1, is_default: true, speaker_id: 'v1', variant_name: null, engine: 'xtts', preview_url: null, samples: [] },
            { name: 'p2', wav_count: 1, speed: 1, is_default: true, speaker_id: 'v2', variant_name: null, engine: 'xtts', preview_url: null, samples: [] },
        ] as any[];

        const speakers = [
            { id: 'v1', name: 'Voice A', default_profile_name: 'p1', created_at: 0, updated_at: 0 },
            { id: 'v2', name: 'Voice B', default_profile_name: 'p2', created_at: 0, updated_at: 0 },
        ];

        const engines = [{ engine_id: 'xtts', enabled: true, status: 'ready', display_name: 'XTTS' }] as any[];

        const { result } = renderHook(() =>
            useVoicesData({
                speakers,
                activeSpeakerProfiles: profiles,
                disabledSpeakerProfiles: [],
                engines,
                searchQuery: '',
                engineFilter: 'all',
                exportVoiceName: null,
                voiceMetadataMap: metadataMap,
                classFilter: 'creature',
            })
        );

        expect(result.current.filteredVoices).toHaveLength(1);
        expect(result.current.filteredVoices[0].name).toBe('Voice B');
    });

    it('filters by searchQuery over tags and description', async () => {
        const { useVoicesData } = await import('@/hooks/useVoicesData');
        const { renderHook } = await import('@testing-library/react');
        type VoiceMetadata = import('@/types').VoiceMetadata;

        const cowboyMeta: VoiceMetadata = { id: 'v1', name: 'Gravel Road', is_untagged: false, tags: ['cowboy', 'weathered'], description: 'Ranch hand drawl' };
        const otherMeta: VoiceMetadata = { id: 'v2', name: 'Studio Voice', is_untagged: false, tags: ['clean'], description: 'Neutral narrator' };

        const metadataMap = new Map<string, VoiceMetadata>([['v1', cowboyMeta], ['v2', otherMeta]]);

        const profiles = [
            { name: 'p1', wav_count: 1, speed: 1, is_default: true, speaker_id: 'v1', variant_name: null, engine: 'xtts', preview_url: null, samples: [] },
            { name: 'p2', wav_count: 1, speed: 1, is_default: true, speaker_id: 'v2', variant_name: null, engine: 'xtts', preview_url: null, samples: [] },
        ] as any[];

        const speakers = [
            { id: 'v1', name: 'Gravel Road', default_profile_name: 'p1', created_at: 0, updated_at: 0 },
            { id: 'v2', name: 'Studio Voice', default_profile_name: 'p2', created_at: 0, updated_at: 0 },
        ];

        const engines = [{ engine_id: 'xtts', enabled: true, status: 'ready', display_name: 'XTTS' }] as any[];

        const { result } = renderHook(() =>
            useVoicesData({
                speakers,
                activeSpeakerProfiles: profiles,
                disabledSpeakerProfiles: [],
                engines,
                searchQuery: 'cowboy',
                engineFilter: 'all',
                exportVoiceName: null,
                voiceMetadataMap: metadataMap,
            })
        );

        expect(result.current.filteredVoices).toHaveLength(1);
        expect(result.current.filteredVoices[0].name).toBe('Gravel Road');
    });
});

// ---------------------------------------------------------------------------
// 4 — Icon upload: sends multipart and surfaces rejection
// ---------------------------------------------------------------------------
