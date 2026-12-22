import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Job, Settings, TtsEngine, SpeakerProfile, VoiceMetadata } from '@/types';
import { useVoiceManagement } from '@/hooks/useVoiceManagement';
import { VoicesModals } from '@/components/VoicesModals';
import { useVoicesTabState } from '@/hooks/useVoicesTabState';
import { useVoicesData } from '@/hooks/useVoicesData';
import { useVoicesTabActions } from '@/hooks/useVoicesTabActions';
import { VoicesTabHeader } from '@/pages/Voices/components/VoicesTabHeader';
import type { VoicesTab as VoicesTabId } from '@/pages/Voices/components/VoicesTabHeader';
import { VoicesTabContent } from '@/pages/Voices/components/VoicesTabContent';
import { HuggingFaceDiscover } from '@/pages/Voices/components/HuggingFaceDiscover';
import { MetadataEditorModal } from '@/pages/Voices/components/MetadataEditorModal';
import { getDefaultEngineId, isVoiceProfileSelectable } from '@/utils/voiceProfiles';
import { api } from '@/api';
import { downloadBlob } from '@/utils/chapterEditorHelpers';
import { emitToast, TOAST_VISIBLE_MS } from '@/utils/toast';
import { getSection } from '@/pages/Voices/components/metadata/taxonomy';

// ---------------------------------------------------------------------------
// Taxonomy facet options for class/gender/age — sourced from
// design-docs/specs/voice-taxonomy.json (via the bundled metadata/taxonomy.ts
// mirror; a direct JSON import isn't reachable here — the file lives outside
// frontend/'s tsconfig `include` root, so `tsc -b` fails to resolve it) rather
// than a hand-duplicated subset, so additions/renames in the taxonomy (e.g.
// the `not-applicable` gender value) show up here automatically.
// ---------------------------------------------------------------------------
export const CLASS_OPTIONS = getSection('class')?.values ?? [];
export const GENDER_OPTIONS = getSection('gender')?.values ?? [];
export const AGE_OPTIONS = getSection('age')?.values ?? [];

/**
 * Resolve the VoiceMetadata for `editingProfile` — reuses the exact id-first/name-fallback
 * convention as `handleEditMetadata` in this file — drives ScriptEditor's "Suggest from voice
 * qualities" button (INV-4). Exported (pure, no hooks) so this stable-primitive matching can be
 * unit tested directly against stale/rebuilt `voiceGroups` arrays.
 *
 * Matches on `editingProfile.name` (the stable primitive key already used elsewhere for this
 * profile — e.g. handleUpdateSettings/rename/reset-test-text all key off it), not on reference
 * identity: `data.activeVoices`/`disabledVoices` are rebuilt from `speakerProfiles`, which gets
 * entirely new object references on every refetchHome() (unrelated websocket events elsewhere in
 * the app trigger this), so a `.includes(editingProfile)` reference-equality search would
 * silently go stale mid-session.
 */
export function resolveEditingVoiceMetadata(
    editingProfile: SpeakerProfile | null | undefined,
    voiceGroups: Array<{ id: string; name: string; profiles: SpeakerProfile[] }>,
    voiceMetadataMap: Map<string, VoiceMetadata>,
    voiceMetadataList: VoiceMetadata[]
): VoiceMetadata | undefined {
    if (!editingProfile) return undefined;
    const group = voiceGroups.find(v => v.profiles.some(p => p.name === editingProfile.name));
    if (!group) return undefined;
    return voiceMetadataMap.get(group.id) ?? voiceMetadataList.find(m => m.name === group.name);
}

interface VoicesTabProps {
    onRefresh: () => void | Promise<void>;
    speakerProfiles: SpeakerProfile[];
    testProgress: Record<string, { progress: number; started_at?: number }>;
    jobs?: Record<string, Job>;
    settings?: Settings;
    engines?: TtsEngine[];
}

export const VoicesTab: React.FC<VoicesTabProps> = ({ onRefresh, speakerProfiles, testProgress, jobs = {}, engines = [] }) => {
    const navigate = useNavigate();
    const state = useVoicesTabState({ speakerProfiles, engines });

    // ---------------------------------------------------------------------------
    // Local / Discover tab state — R5-T4
    // ---------------------------------------------------------------------------
    const [voicesTab, setVoicesTab] = useState<VoicesTabId>('local');

    // ---------------------------------------------------------------------------
    // Bulk select mode — persona fast-follow (Large Catalog Curator): every
    // destructive/organizational action was previously one-card-at-a-time via
    // each card's overflow menu. Selection is a Set of voice-group ids (the
    // same id space as VoicesTabContent's `voice.id`).
    // ---------------------------------------------------------------------------
    const [selectMode, setSelectMode] = useState(false);
    const [selectedVoiceIds, setSelectedVoiceIds] = useState<Set<string>>(new Set());
    const pendingBulkDeletesRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

    const handleToggleSelectMode = useCallback(() => {
        setSelectMode(prev => !prev);
        setSelectedVoiceIds(new Set());
    }, []);

    const handleToggleVoiceSelect = useCallback((voiceId: string) => {
        setSelectedVoiceIds(prev => {
            const next = new Set(prev);
            if (next.has(voiceId)) next.delete(voiceId);
            else next.add(voiceId);
            return next;
        });
    }, []);

    // ---------------------------------------------------------------------------
    // Voice metadata — fetched from GET /api/voices/ (Phase C endpoint)
    // ---------------------------------------------------------------------------
    const [voiceMetadataList, setVoiceMetadataList] = useState<VoiceMetadata[]>([]);
    const [metadataEditorVoice, setMetadataEditorVoice] = useState<VoiceMetadata | null>(null);

    const fetchMetadata = useCallback(async () => {
        try {
            const list = await api.listVoicesWithMetadata();
            if (Array.isArray(list)) setVoiceMetadataList(list);
        } catch {
            // Non-fatal: metadata features degrade gracefully
        }
    }, []);

    useEffect(() => {
        void fetchMetadata();
    }, [fetchMetadata]);

    // Build a map keyed by voice id for O(1) lookup in filtering
    const voiceMetadataMap = useMemo<Map<string, VoiceMetadata>>(
        () => new Map(voiceMetadataList.map(m => [m.id, m])),
        [voiceMetadataList]
    );

    // Free-form tag filter options — derived from live voice metadata (not the
    // fixed taxonomy vocabulary), same pattern as VariantFilterBar's
    // performance_tags chip derivation: dedupe + sort whatever tags currently
    // exist across the catalog.
    const tagFilterOptions = useMemo(() => {
        const allTags = Array.from(new Set(voiceMetadataList.flatMap(m => m.tags ?? []))).sort();
        return allTags.map(tag => ({ id: tag, label: tag }));
    }, [voiceMetadataList]);

    const management = useVoiceManagement(
        onRefresh,
        state.activeSpeakerProfiles,
        (config) => state.setConfirmConfig(config),
        jobs
    );

    const data = useVoicesData({
        speakers: management.speakers,
        activeSpeakerProfiles: state.activeSpeakerProfiles,
        disabledSpeakerProfiles: state.disabledSpeakerProfiles,
        engines,
        searchQuery: state.searchQuery,
        engineFilter: state.engineFilter,
        exportVoiceName: state.exportVoiceName,
        voiceMetadataMap,
        classFilter: state.classFilter,
        genderFilter: state.genderFilter,
        ageFilter: state.ageFilter,
        tagFilter: state.tagFilter,
    });

    // Bulk delete/export operate on the same (id, name, profiles.length) shape
    // VoicesTabContent already derives per-voice; look it up from the active list.
    const findSelectedVoice = useCallback(
        (id: string) => data.allVoices.find(v => v.id === id),
        [data.allVoices]
    );

    const handleBulkExport = useCallback(async () => {
        const ids = Array.from(selectedVoiceIds);
        const names = ids.map(id => findSelectedVoice(id)?.name).filter((n): n is string => Boolean(n));
        // One download per voice, one after the other (no batch export endpoint
        // exists): each bundle is fetched, saved, and only then the next starts.
        // A voice that fails is named in one toast; the rest still download.
        const failed: string[] = [];
        for (const name of names) {
            try {
                const res = await fetch(api.exportVoiceBundleUrl(name, false));
                if (!res.ok) throw new Error(`Export failed (${res.status})`);
                downloadBlob(await res.blob(), `${name}.voice.zip`);
            } catch (err) {
                console.error('Failed to export voice', name, err);
                failed.push(name);
            }
        }
        if (failed.length > 0) {
            emitToast(`Couldn't export ${failed.join(', ')}`, undefined, { tone: 'error' });
        }
    }, [selectedVoiceIds, findSelectedVoice]);

    const handleBulkDelete = useCallback(() => {
        const ids = Array.from(selectedVoiceIds);
        const targets = ids
            .map(id => findSelectedVoice(id))
            .filter((v): v is { id: string; name: string; profiles: SpeakerProfile[] } => Boolean(v));
        if (targets.length === 0) return;

        state.handleRequestConfirm({
            title: 'Delete voices?',
            message: `Delete ${targets.length} voice${targets.length !== 1 ? 's' : ''} and all their variants? This cannot be undone.`,
            isDestructive: true,
            onConfirm: () => {
                // Deferred delete + one aggregate "Undo" toast (mirrors the
                // single-voice pattern in useVoiceManagement.handleDelete) —
                // the actual DELETE calls fire only once the toast's undo
                // window elapses.
                if (pendingBulkDeletesRef.current) clearTimeout(pendingBulkDeletesRef.current);
                pendingBulkDeletesRef.current = setTimeout(async () => {
                    pendingBulkDeletesRef.current = null;
                    await Promise.all(targets.map(v => {
                        const deleteUrl = v.id
                            ? `/api/speakers/${v.id}`
                            : `/api/speaker-profiles/${encodeURIComponent(v.profiles[0]?.name || '')}`;
                        return fetch(deleteUrl, { method: 'DELETE' }).catch(err => {
                            console.error('Failed to delete voice', v.name, err);
                        });
                    }));
                    onRefresh();
                }, TOAST_VISIBLE_MS);

                emitToast(`Deleted ${targets.length} voice${targets.length !== 1 ? 's' : ''}.`, {
                    label: 'Undo',
                    onClick: () => {
                        if (pendingBulkDeletesRef.current) {
                            clearTimeout(pendingBulkDeletesRef.current);
                            pendingBulkDeletesRef.current = null;
                        }
                    },
                });
                setSelectedVoiceIds(new Set());
                setSelectMode(false);
            },
        });
    }, [selectedVoiceIds, findSelectedVoice, state, onRefresh]);

    const actions = useVoicesTabActions({
        state,
        management,
        onRefresh,
        engines,
        allVoices: data.allVoices
    });

    // Open metadata editor for a voice group (identified by group id = speaker id)
    const handleEditMetadata = useCallback((voiceGroupId: string, voiceName: string) => {
        // Try to find by id first, then fall back to name match
        const meta = voiceMetadataMap.get(voiceGroupId)
            ?? voiceMetadataList.find(m => m.name === voiceName)
            ?? { id: voiceGroupId, name: voiceName, is_untagged: true };
        setMetadataEditorVoice(meta);
    }, [voiceMetadataMap, voiceMetadataList]);

    const handleMetadataSaved = useCallback((updated: VoiceMetadata) => {
        setVoiceMetadataList(prev =>
            prev.some(m => m.id === updated.id)
                ? prev.map(m => m.id === updated.id ? updated : m)
                : [...prev, updated]
        );
    }, []);

    return (
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%', position: 'relative' }}>
            <h1 style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>
                Voices
            </h1>
            <VoicesTabHeader
                searchQuery={state.searchQuery}
                setSearchQuery={state.setSearchQuery}
                engineFilter={state.engineFilter}
                setEngineFilter={state.setEngineFilter}
                engineFilterOptions={data.engineFilterOptions}
                classFilter={state.classFilter}
                setClassFilter={state.setClassFilter}
                classOptions={CLASS_OPTIONS}
                genderFilter={state.genderFilter}
                setGenderFilter={state.setGenderFilter}
                genderOptions={GENDER_OPTIONS}
                ageFilter={state.ageFilter}
                setAgeFilter={state.setAgeFilter}
                ageOptions={AGE_OPTIONS}
                tagFilter={state.tagFilter}
                setTagFilter={state.setTagFilter}
                tagOptions={tagFilterOptions}
                isImportingVoice={state.isImportingVoice}
                exportVoiceDisabled={data.exportVoiceOptions.length === 0}
                importInputRef={state.importInputRef}
                onImportClick={(event) => void actions.handleImportVoiceBundle(event.target.files?.[0] || null)}
                onExportClick={() => {
                    if (data.exportVoiceOptions.length === 0) return;
                    state.setExportVoiceName(data.exportVoiceOptions[0].value);
                    state.setIncludeSourceWavs(false);
                }}
                onCreateClick={() => state.setIsCreateModalOpen(true)}
                onGuideClick={() => state.setShowGuide(true)}
                activeTab={voicesTab}
                onTabChange={setVoicesTab}
                selectMode={selectMode}
                onToggleSelectMode={handleToggleSelectMode}
            />

            {voicesTab === 'local' ? (
                <VoicesTabContent
                    voices={state.engineFilter === 'disabled' ? data.disabledVoices : data.activeVoices}
                    filteredVoices={data.filteredVoices}
                    engineFilter={state.engineFilter}
                    onRefresh={onRefresh}
                    handleTest={management.handleTest}
                    handleDelete={management.handleDelete}
                    handleBuildNow={management.handleBuildNow}
                    testProgress={testProgress}
                    handleRequestConfirm={state.handleRequestConfirm}
                    buildingProfiles={management.buildingProfiles}
                    onSetDefault={management.handleSetDefault}
                    onRename={(s) => {
                        state.setRenameSpeakerId(s.id);
                        state.setOriginalSpeakerName(s.name);
                        state.setNewSpeakerName(s.name);
                        state.setIsRenameModalOpen(true);
                    }}
                    onAddVariant={(s, profiles) => {
                        state.setAddVariantSpeaker({ speaker: s, nextVariantNum: profiles.length + 1 });
                        state.setNewVariantNameModal(`Variant ${profiles.length + 1}`);
                        state.setNewVariantEngine(
                            profiles.find(profile => isVoiceProfileSelectable(profile, engines))?.engine || getDefaultEngineId(engines),
                        );
                        state.setIsAddVariantModalOpen(true);
                    }}
                    onMoveVariant={(p) => {
                        state.setMoveVariantProfile(p);
                        state.setSelectedMoveSpeakerId('');
                        state.setIsMoveVariantModalOpen(true);
                    }}
                    onExportVoice={(voiceName) => {
                        state.setExportVoiceName(voiceName);
                        state.setIncludeSourceWavs(false);
                    }}
                    expandedVoiceId={state.expandedVoiceId}
                    setExpandedVoiceId={state.setExpandedVoiceId}
                    engines={engines}
                    onCreateClick={() => state.setIsCreateModalOpen(true)}
                    voiceMetadataMap={voiceMetadataMap}
                    onEditMetadata={handleEditMetadata}
                    onNavigateToLab={(id) => navigate(`/voices/${id}`)}
                    selectMode={selectMode}
                    selectedIds={selectedVoiceIds}
                    onToggleSelect={handleToggleVoiceSelect}
                    onBulkDelete={handleBulkDelete}
                    onBulkExport={handleBulkExport}
                />
            ) : (
                <div style={{ flex: 1, overflowY: 'auto', padding: '2rem' }}>
                    <div style={{ maxWidth: '900px', margin: '0 auto' }}>
                        <HuggingFaceDiscover
                            onImported={() => {
                                void onRefresh();
                                void fetchMetadata();
                            }}
                        />
                    </div>
                </div>
            )}

            <VoicesModals
                isCreateModalOpen={state.isCreateModalOpen}
                setIsCreateModalOpen={state.setIsCreateModalOpen}
                newVoiceName={state.newVoiceName}
                setNewVoiceName={state.setNewVoiceName}
                newVoiceEngine={state.newVoiceEngine}
                setNewVoiceEngine={state.setNewVoiceEngine}
                engines={engines}
                isCreatingVoice={state.isCreatingVoice}
                handleCreateVoice={actions.handleCreateVoice}
                newVoiceSamples={state.newVoiceSamples}
                setNewVoiceSamples={state.setNewVoiceSamples}
                newVoiceVoiceId={state.newVoiceVoiceId}
                setNewVoiceVoiceId={state.setNewVoiceVoiceId}
                isRenameModalOpen={state.isRenameModalOpen}
                setIsRenameModalOpen={state.setIsRenameModalOpen}
                originalSpeakerName={state.originalSpeakerName}
                newSpeakerName={state.newSpeakerName}
                setNewSpeakerName={state.setNewSpeakerName}
                isRenamingSpeaker={state.isRenamingSpeaker}
                handleRenameSpeaker={actions.handleRenameSpeaker}
                isAddVariantModalOpen={state.isAddVariantModalOpen}
                setIsAddVariantModalOpen={state.setIsAddVariantModalOpen}
                addVariantSpeaker={state.addVariantSpeaker}
                newVariantNameModal={state.newVariantNameModal}
                setNewVariantNameModal={state.setNewVariantNameModal}
                newVariantEngine={state.newVariantEngine}
                setNewVariantEngine={state.setNewVariantEngine}
                newVariantVoiceId={state.newVariantVoiceId}
                setNewVariantVoiceId={state.setNewVariantVoiceId}
                isAddingVariantModal={state.isAddingVariantModal}
                handleAddVariant={actions.handleAddVariant}
                isMoveVariantModalOpen={state.isMoveVariantModalOpen}
                setIsMoveVariantModalOpen={state.setIsMoveVariantModalOpen}
                moveVariantProfile={state.moveVariantProfile}
                allVoices={data.allVoices}
                selectedMoveSpeakerId={state.selectedMoveSpeakerId}
                setSelectedMoveSpeakerId={state.setSelectedMoveSpeakerId}
                isMovingVariant={state.isMovingVariant}
                handleMoveVariant={actions.handleMoveVariant}
                showGuide={state.showGuide}
                setShowGuide={state.setShowGuide}
                confirmConfig={state.confirmConfig}
                setConfirmConfig={state.setConfirmConfig}
                exportVoiceName={state.exportVoiceName}
                setExportVoiceName={state.setExportVoiceName}
                includeSourceWavs={state.includeSourceWavs}
                setIncludeSourceWavs={state.setIncludeSourceWavs}
                handleConfirmExportVoice={actions.handleConfirmExportVoice}
                exportVoiceOptions={data.exportVoiceOptions}
            />

            <MetadataEditorModal
                isOpen={metadataEditorVoice !== null}
                voice={metadataEditorVoice}
                onClose={() => setMetadataEditorVoice(null)}
                onSaved={handleMetadataSaved}
            />
        </div>
    );
};
