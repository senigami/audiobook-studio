import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { Job, Settings, TtsEngine, SpeakerProfile, VoiceMetadata } from '@/types';
import { useVoiceManagement } from '@/hooks/useVoiceManagement';
import { VoicesModals } from '@/pages/Voices/components/VoicesModals';
import { useVoicesTabState } from '@/hooks/useVoicesTabState';
import { useVoicesData, type VoiceGroup } from '@/hooks/useVoicesData';
import { useVoicesTabActions } from '@/hooks/useVoicesTabActions';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { VoicesToolbar, type VoicesTab as VoicesTabId } from '@/pages/Voices/components/VoicesToolbar';
import { VoicesBlockedBanner } from '@/pages/Voices/components/VoicesBlockedBanner';
import { VoiceList } from '@/pages/Voices/components/VoiceList';
import { HuggingFaceDiscover } from '@/pages/Voices/components/HuggingFaceDiscover';
import { VoiceDetail } from '@/pages/VoiceLab/VoiceDetail';
import { getDefaultEngineId, isVoiceProfileSelectable } from '@/utils/voiceProfiles';
import { api } from '@/api';
import { downloadBlob } from '@/utils/chapterEditorHelpers';
import { emitToast } from '@/utils/toast';
import { getSection } from '@/pages/Voices/components/metadata/taxonomy';

/** Phone width: the list and the editor take turns, as in Contacts on iPhone. */
export const VOICES_COMPACT_QUERY = '(max-width: 768px)';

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
 * identity: `data.voices` is rebuilt from `speakerProfiles`, which gets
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

/**
 * The Voices page (M4, #547 and #548): the list of every voice on the left
 * and the selected voice's editor on the right, as in Contacts. `/voices`
 * shows the first voice; `/voices/:id` selects one. At phone width the list
 * and the editor take turns.
 */
export const VoicesTab: React.FC<VoicesTabProps> = ({ onRefresh, speakerProfiles, testProgress, jobs = {}, engines = [] }) => {
    const navigate = useNavigate();
    const { id: routeVoiceId } = useParams<{ id?: string }>();
    const isCompact = useMediaQuery(VOICES_COMPACT_QUERY);
    const state = useVoicesTabState({ speakerProfiles, engines });

    const [voicesTab, setVoicesTab] = useState<VoicesTabId>('local');

    // Select mode (bulk export and delete): a Set of voice-group ids.
    const [selectMode, setSelectMode] = useState(false);
    const [selectedVoiceIds, setSelectedVoiceIds] = useState<Set<string>>(new Set());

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

    // Voice metadata (GET /api/voices/) and which books use each profile.
    const [voiceMetadataList, setVoiceMetadataList] = useState<VoiceMetadata[]>([]);
    const [metadataLoaded, setMetadataLoaded] = useState(false);
    const [usageByProfile, setUsageByProfile] = useState<Record<string, string[]> | null>(null);

    const fetchMetadata = useCallback(async () => {
        try {
            const list = await api.listVoicesWithMetadata();
            if (Array.isArray(list)) setVoiceMetadataList(list);
        } catch {
            // Non-fatal: metadata features degrade gracefully
        } finally {
            setMetadataLoaded(true);
        }
    }, []);

    useEffect(() => {
        void fetchMetadata();
    }, [fetchMetadata]);

    // Refetched when the set of profile names changes (a rename, a new or
    // deleted variant), not on every refresh of the same profiles.
    const profileNamesKey = useMemo(() => speakerProfiles.map(p => p.name).sort().join('\n'), [speakerProfiles]);
    useEffect(() => {
        let cancelled = false;
        api.getVoiceUsage()
            .then(res => { if (!cancelled) setUsageByProfile(res?.profiles ?? {}); })
            .catch(() => { if (!cancelled) setUsageByProfile(null); });
        return () => { cancelled = true; };
    }, [profileNamesKey]);

    const voiceMetadataMap = useMemo<Map<string, VoiceMetadata>>(
        () => new Map(voiceMetadataList.map(m => [m.id, m])),
        [voiceMetadataList]
    );

    // Free-form tag filter options: whatever tags exist across the catalog.
    const tagFilterOptions = useMemo(() => {
        const allTags = Array.from(new Set(voiceMetadataList.flatMap(m => m.tags ?? []))).sort();
        return allTags.map(tag => ({ id: tag, label: tag }));
    }, [voiceMetadataList]);

    const management = useVoiceManagement(
        onRefresh,
        speakerProfiles,
        (config) => state.setConfirmConfig(config),
        jobs
    );

    // Voices (and variants) with a delete waiting out its undo window are hidden.
    const visibleActiveProfiles = useMemo(
        () => state.activeSpeakerProfiles.filter(p => !management.hiddenKeys.has(p.name)),
        [state.activeSpeakerProfiles, management.hiddenKeys]
    );
    const visibleDisabledProfiles = useMemo(
        () => state.disabledSpeakerProfiles.filter(p => !management.hiddenKeys.has(p.name)),
        [state.disabledSpeakerProfiles, management.hiddenKeys]
    );

    const data = useVoicesData({
        speakers: management.speakers,
        activeSpeakerProfiles: visibleActiveProfiles,
        disabledSpeakerProfiles: visibleDisabledProfiles,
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

    // Until speakers and metadata are in, every profile would group as
    // "Unassigned", so nothing is selected yet.
    const voicesLoaded = metadataLoaded && management.speakersLoaded;

    // The selected voice is the route's. On a wide window /voices moves to the
    // first voice's own URL, so searching or filtering never swaps the open
    // editor (and its unsaved edits) for another voice.
    const routeVoice = voicesLoaded && routeVoiceId ? data.voices.find(v => v.id === routeVoiceId) : undefined;
    const selectedVoice: VoiceGroup | undefined = routeVoice;
    const firstVoiceId = data.filteredVoices[0]?.id;
    useEffect(() => {
        if (!routeVoiceId && voicesLoaded && !isCompact && voicesTab === 'local' && firstVoiceId) {
            navigate(`/voices/${encodeURIComponent(firstVoiceId)}`, { replace: true });
        }
    }, [routeVoiceId, voicesLoaded, isCompact, voicesTab, firstVoiceId, navigate]);

    // An id that names no voice (deleted, or a stale link) goes back to the
    // list. A speaker or a voice's details still count as known: the profiles
    // come from /api/home and can arrive after them.
    const routeIdKnown = Boolean(routeVoiceId) && (
        Boolean(routeVoice)
        || management.speakers.some(s => s.id === routeVoiceId)
        || voiceMetadataMap.has(routeVoiceId!)
        || (routeVoiceId!.startsWith('unassigned-') && speakerProfiles.length === 0)
    );
    useEffect(() => {
        if (routeVoiceId && voicesLoaded && !routeIdKnown) {
            navigate('/voices', { replace: true });
        }
    }, [routeVoiceId, voicesLoaded, routeIdKnown, navigate]);

    // "Engine off" goes back to All once no voice is off.
    useEffect(() => {
        if (state.engineFilter === 'disabled' && voicesLoaded && data.blockedVoices.length === 0) {
            state.setEngineFilter('all');
        }
    }, [state, voicesLoaded, data.blockedVoices.length]);

    // A voice outside any speaker (Unassigned) finds its details by name.
    const selectedMetadata: VoiceMetadata | null = selectedVoice
        ? voiceMetadataMap.get(selectedVoice.id)
            ?? (selectedVoice.isUnassigned ? voiceMetadataList.find(m => m.name === selectedVoice.name) : undefined)
            ?? null
        : null;

    const findSelectedVoice = useCallback(
        (id: string) => data.allVoices.find(v => v.id === id),
        [data.allVoices]
    );

    const handleBulkExport = useCallback(async () => {
        const ids = Array.from(selectedVoiceIds);
        const names = ids.map(id => findSelectedVoice(id)?.name).filter((n): n is string => Boolean(n));
        // One download per voice, one after the other (no batch export endpoint
        // exists). A voice that fails is named in one toast; the rest still download.
        const failed: string[] = [];
        let reason: string | undefined;
        for (const name of names) {
            try {
                downloadBlob(await api.exportVoiceBundle(name), `${name}.voice.zip`);
            } catch (err) {
                console.error('Failed to export voice', name, err);
                failed.push(name);
                reason = err instanceof Error ? err.message : undefined;
            }
        }
        if (failed.length > 0) {
            emitToast(`Couldn't export ${failed.join(', ')}`, undefined, { tone: 'error', detail: failed.length === 1 ? reason : undefined });
        }
    }, [selectedVoiceIds, findSelectedVoice]);

    const handleBulkDelete = useCallback(() => {
        const targets = Array.from(selectedVoiceIds)
            .map(id => findSelectedVoice(id))
            .filter((v): v is VoiceGroup => Boolean(v));
        if (targets.length === 0) return;

        // Rows hide at once; the requests wait out the undo window.
        management.handleDeleteVoices(targets);
        setSelectedVoiceIds(new Set());
        setSelectMode(false);
    }, [selectedVoiceIds, findSelectedVoice, management]);

    const actions = useVoicesTabActions({
        state,
        management,
        onRefresh,
        engines,
        allVoices: data.allVoices
    });

    const handleMetadataSaved = useCallback((updated: VoiceMetadata) => {
        setVoiceMetadataList(prev =>
            prev.some(m => m.id === updated.id)
                ? prev.map(m => m.id === updated.id ? updated : m)
                : [...prev, updated]
        );
    }, []);

    const handleTurnOnEngine = useCallback(async (engineId: string) => {
        const name = engines.find(e => e.engine_id === engineId)?.display_name || engineId;
        try {
            await api.updateEngineSettings(engineId, { enabled: true });
            await onRefresh();
            emitToast(`${name} is on`);
        } catch (err: any) {
            emitToast(`Couldn't turn on ${name}`, undefined, { tone: 'error', detail: err?.message });
        }
    }, [engines, onRefresh]);

    const openRename = useCallback((voice: VoiceGroup) => {
        state.setRenameSpeakerId(voice.isUnassigned ? '' : voice.id);
        state.setOriginalSpeakerName(voice.name);
        state.setNewSpeakerName(voice.name);
        state.setIsRenameModalOpen(true);
    }, [state]);

    const openExport = useCallback((voiceName: string) => {
        state.setExportVoiceName(voiceName);
        state.setIncludeSourceWavs(false);
    }, [state]);

    const openAddVariant = useCallback((voice: VoiceGroup) => {
        const speaker = { id: voice.isUnassigned ? '' : voice.id, name: voice.name, default_profile_name: voice.profiles[0]?.name || null, created_at: 0, updated_at: 0 };
        state.setAddVariantSpeaker({ speaker, nextVariantNum: voice.profiles.length + 1 });
        state.setNewVariantNameModal(`Variant ${voice.profiles.length + 1}`);
        state.setNewVariantEngine(
            voice.profiles.find(profile => isVoiceProfileSelectable(profile, engines))?.engine || getDefaultEngineId(engines),
        );
        state.setIsAddVariantModalOpen(true);
    }, [state, engines]);

    const openMoveVariant = useCallback((profile: SpeakerProfile) => {
        state.setMoveVariantProfile(profile);
        state.setSelectedMoveSpeakerId('');
        state.setIsMoveVariantModalOpen(true);
    }, [state]);

    // Books that name any of the voice's variants, each counted once.
    const usageCount = (voice: VoiceGroup): number | null => {
        if (!usageByProfile) return null;
        const books = new Set<string>();
        voice.profiles.forEach(p => (usageByProfile[p.name] ?? []).forEach(id => books.add(id)));
        return books.size;
    };

    const showList = !isCompact || !routeVoiceId;
    const showDetail = Boolean(selectedVoice) && (!isCompact || Boolean(routeVoiceId));

    return (
        <div className="voices-page">
            <h1 className="sr-only">Voices</h1>
            <VoicesToolbar
                activeTab={voicesTab}
                onTabChange={setVoicesTab}
                isImportingVoice={state.isImportingVoice}
                importInputRef={state.importInputRef}
                onImportFile={(file) => void actions.handleImportVoiceBundle(file)}
                exportVoiceDisabled={data.exportVoiceOptions.length === 0}
                onExportClick={() => {
                    if (data.exportVoiceOptions.length === 0) return;
                    openExport(selectedVoice && !selectedVoice.isUnassigned ? selectedVoice.name : data.exportVoiceOptions[0].value);
                }}
                selectMode={selectMode}
                onToggleSelectMode={handleToggleSelectMode}
                onGuideClick={() => state.setShowGuide(true)}
                onCreateClick={() => state.setIsCreateModalOpen(true)}
            />

            {voicesTab === 'local' ? (
                <>
                    {/* At phone width an open voice has the whole screen; its Engine row shows the state. */}
                    {showList && (
                        <VoicesBlockedBanner
                            blockedVoices={data.blockedVoices}
                            engines={engines}
                            onTurnOnEngine={handleTurnOnEngine}
                            onOpenEngines={() => navigate('/engines')}
                        />
                    )}
                    <div className={`voices-split${showDetail && isCompact ? ' voices-split--detail' : ''}`}>
                        {showList && (
                            <VoiceList
                                voiceCount={data.voices.length}
                                voices={data.filteredVoices}
                                selectedId={selectedVoice?.id ?? null}
                                onSelect={(id) => navigate(`/voices/${encodeURIComponent(id)}`)}
                                engines={engines}
                                voiceMetadataMap={voiceMetadataMap}
                                buildingProfiles={management.buildingProfiles}
                                searchQuery={state.searchQuery}
                                setSearchQuery={state.setSearchQuery}
                                filters={{
                                    engineFilter: state.engineFilter,
                                    setEngineFilter: state.setEngineFilter,
                                    engineFilterOptions: data.engineFilterOptions,
                                    classFilter: state.classFilter,
                                    setClassFilter: state.setClassFilter,
                                    classOptions: CLASS_OPTIONS,
                                    genderFilter: state.genderFilter,
                                    setGenderFilter: state.setGenderFilter,
                                    genderOptions: GENDER_OPTIONS,
                                    ageFilter: state.ageFilter,
                                    setAgeFilter: state.setAgeFilter,
                                    ageOptions: AGE_OPTIONS,
                                    tagFilter: state.tagFilter,
                                    setTagFilter: state.setTagFilter,
                                    tagOptions: tagFilterOptions,
                                }}
                                onCreateClick={() => state.setIsCreateModalOpen(true)}
                                selectMode={selectMode}
                                selectedIds={selectedVoiceIds}
                                onToggleSelect={handleToggleVoiceSelect}
                                onBulkDelete={handleBulkDelete}
                                onBulkExport={handleBulkExport}
                            />
                        )}
                        {showDetail && selectedVoice && (
                            <section className="voices-split__detail" aria-label={`${selectedVoice.name} voice`}>
                                <VoiceDetail
                                    key={selectedVoice.id}
                                    voice={selectedVoice}
                                    metadata={selectedMetadata}
                                    engines={engines}
                                    testProgress={testProgress}
                                    buildingProfiles={management.buildingProfiles}
                                    usageCount={usageCount(selectedVoice)}
                                    onRefresh={() => void onRefresh()}
                                    onBuildNow={management.handleBuildNow}
                                    onDeleteVariant={management.handleDelete}
                                    requestConfirm={state.handleRequestConfirm}
                                    onAddVariant={() => openAddVariant(selectedVoice)}
                                    onMoveVariant={openMoveVariant}
                                    onMetadataSaved={handleMetadataSaved}
                                    onRename={() => openRename(selectedVoice)}
                                    onExport={() => openExport(selectedVoice.name)}
                                    onSetDefault={management.handleSetDefault}
                                    onDelete={() => {
                                        // Undoable: the voice and its variants hide now and the
                                        // delete waits out the Undo window on this page.
                                        management.handleDeleteVoice(selectedVoice);
                                        if (routeVoiceId) navigate('/voices', { replace: true });
                                    }}
                                    onOpenEngines={() => navigate('/engines')}
                                    onBack={isCompact ? () => navigate('/voices') : undefined}
                                />
                            </section>
                        )}
                    </div>
                </>
            ) : (
                <div className="voices-page__discover">
                    <HuggingFaceDiscover
                        onImported={() => {
                            void onRefresh();
                            void fetchMetadata();
                        }}
                    />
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
        </div>
    );
};
