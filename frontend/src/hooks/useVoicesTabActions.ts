import { type TtsEngine } from '@/types';
import { fetchOk } from '@/utils/saveFeedback';
import { api } from '@/api';
import { downloadBlob } from '@/utils/chapterEditorHelpers';
import { emitToast } from '@/utils/toast';

interface UseVoicesTabActionsProps {
    state: any; // Result from useVoicesTabState
    management: any; // Result from useVoiceManagement
    onRefresh: () => void | Promise<void>;
    engines: TtsEngine[];
    allVoices: any[];
}

export const engineHasStockVoices = (engines: TtsEngine[], engineId: string): boolean =>
    Boolean(engines.find(e => e.engine_id === engineId)?.behavior?.features?.includes('stock_voices'));

export function useVoicesTabActions({
    state,
    management,
    onRefresh,
    engines,
    allVoices
}: UseVoicesTabActionsProps) {
    const {
        fetchSpeakers,
        handleUpdateEngine,
        formatError
    } = management;

    const saveVoiceAssetId = async (profileName: string, voiceId: string): Promise<boolean> => {
        try {
            const resp = await fetch(`/api/speaker-profiles/${encodeURIComponent(profileName)}/voice-asset-id`, {
                method: 'POST',
                body: new URLSearchParams({ voice_id: voiceId })
            });
            return resp.ok;
        } catch (err) {
            console.error('Failed to save the chosen voice', err);
            return false;
        }
    };

    const alertSaveFailed = (message: string) => {
        state.handleRequestConfirm({ title: 'Voice not fully saved', message, onConfirm: () => {}, isAlert: true });
    };

    const handleCreateVoice = async () => {
        state.setIsCreatingVoice(true);
        const nameToUse = state.newVoiceName.trim();
        try {
            const resp = await fetch('/api/speakers', {
                method: 'POST',
                body: new URLSearchParams({ name: nameToUse })
            });
            if (resp.ok) {
                const firstReadyEngine = engines.find(e => e.enabled && e.status === 'ready')?.engine_id || engines?.[0]?.engine_id || '';
                const data = await resp.json();
                // The server may store the profile under a different name (taken or invalid name).
                const profileName: string = data.profile_name || nameToUse;
                const isStock = engineHasStockVoices(engines, state.newVoiceEngine);
                const failures: string[] = [];
                if (!(await handleUpdateEngine(profileName, state.newVoiceEngine))) {
                    failures.push('the engine');
                }

                const stockVoiceId = (state.newVoiceVoiceId ?? '').trim();
                if (stockVoiceId && isStock && failures.length === 0) {
                    if (!(await saveVoiceAssetId(profileName, stockVoiceId))) failures.push('the chosen voice');
                }

                // Upload any samples provided at creation time.
                const samplesToUpload: File[] = isStock ? [] : (state.newVoiceSamples ?? []);
                if (samplesToUpload.length > 0) {
                    const formData = new FormData();
                    samplesToUpload.forEach((f: File) => formData.append('files', f));
                    try {
                        await fetchOk(`/api/speaker-profiles/${encodeURIComponent(profileName)}/samples/upload`, {
                            method: 'POST',
                            body: formData
                        });
                    } catch (uploadErr) {
                        console.error('Failed to upload samples during voice creation', uploadErr);
                        failures.push('the samples');
                    }
                }

                state.setIsCreateModalOpen(false);
                state.setNewVoiceName('');
                state.setNewVoiceEngine(firstReadyEngine);
                state.setNewVoiceSamples([]);
                state.setNewVoiceVoiceId?.('');
                await Promise.all([Promise.resolve(onRefresh()), fetchSpeakers()]);
                if (data.id) state.setExpandedVoiceId(data.id);
                if (failures.length > 0) {
                    alertSaveFailed(`"${nameToUse}" was created, but saving ${failures.join(' and ')} failed. Open the voice and set it again.`);
                }
            } else {
                alertSaveFailed(`Could not create "${nameToUse}". ${await resp.text().catch(() => '')}`.trim());
            }
        } finally {
            state.setIsCreatingVoice(false);
        }
    };

    const handleRenameSpeaker = async () => {
        if (!state.renameSpeakerId && !state.originalSpeakerName) return;
        state.setIsRenamingSpeaker(true);
        try {
            const formData = new URLSearchParams();
            formData.append('id', state.renameSpeakerId || '');
            formData.append('new_name', state.newSpeakerName.trim());
            const url = state.renameSpeakerId 
                ? `/api/speakers/${state.renameSpeakerId}` 
                : `/api/speaker-profiles/${encodeURIComponent(state.originalSpeakerName)}/rename`;
            
            const resp = await fetch(url, {
                method: 'POST',
                body: formData
            });
            if (resp.ok) {
                const renamedTo = state.newSpeakerName.trim();
                state.setIsRenameModalOpen(false);
                if (!state.renameSpeakerId) {
                    state.setExpandedVoiceId((prev: string | null) => prev === `unassigned-${state.originalSpeakerName}` ? `unassigned-${renamedTo}` : prev);
                }
                await Promise.all([Promise.resolve(onRefresh()), fetchSpeakers()]);
            } else {
                const err = await resp.json();
                state.handleRequestConfirm({
                    title: 'Rename Failed',
                    message: formatError(err, 'An unknown error occurred while renaming the voice.'),
                    onConfirm: () => {},
                    isAlert: true
                });
            }
        } finally {
            state.setIsRenamingSpeaker(false);
        }
    };

    const handleAddVariant = async () => {
        if (!state.addVariantSpeaker || (!state.addVariantSpeaker.speaker.id && !state.addVariantSpeaker.speaker.name)) return;
        const vName = state.newVariantNameModal.trim();
        if (!vName) {
            state.handleRequestConfirm({
                title: 'Invalid Name',
                message: 'Please enter a name for the variant.',
                onConfirm: () => {},
                isAlert: true
            });
            return;
        }
        state.setIsAddingVariantModal(true);
        try {
            const formData = new URLSearchParams();
            const sid = state.addVariantSpeaker.speaker.id || state.addVariantSpeaker.speaker.name;
            formData.append('speaker_id', sid);
            formData.append('variant_name', vName);
            formData.append('engine', state.newVariantEngine);
            const resp = await fetch('/api/speaker-profiles', {
                method: 'POST',
                body: formData
            });
            if (resp.ok) {
                const created = await resp.json().catch(() => null);
                const stockVoiceId = (state.newVariantVoiceId ?? '').trim();
                if (stockVoiceId && created?.name && engineHasStockVoices(engines, state.newVariantEngine)) {
                    if (!(await saveVoiceAssetId(created.name, stockVoiceId))) {
                        alertSaveFailed(`The variant was created, but saving the chosen voice failed. Open the variant and set it again.`);
                    }
                }
                state.setNewVariantVoiceId?.('');
                state.setIsAddVariantModalOpen(false);
                state.setAddVariantSpeaker(null);
                state.setNewVariantNameModal('');
                const firstReadyEngine = engines.find(e => e.enabled && e.status === 'ready')?.engine_id || engines?.[0]?.engine_id || '';
                state.setNewVariantEngine(firstReadyEngine);
                const expandedId = (sid.includes('-') && sid.length === 36) ? sid : `unassigned-${sid}`;
                state.setExpandedVoiceId(expandedId);
                onRefresh();
            } else {
                const err = await resp.json();
                state.handleRequestConfirm({
                    title: 'Add Variant Failed',
                    message: formatError(err, 'An unknown error occurred while adding the variant.'),
                    onConfirm: () => {},
                    isAlert: true
                });
            }
        } finally {
            state.setIsAddingVariantModal(false);
        }
    };

    const handleMoveVariant = async () => {
        state.setIsMovingVariant(true);
        try {
            let targetSpeakerId = state.selectedMoveSpeakerId;
            if (state.selectedMoveSpeakerId.startsWith('unassigned-')) {
                const targetVoiceEntry = allVoices.find(v => v.id === state.selectedMoveSpeakerId);
                if (targetVoiceEntry) {
                    const createResp = await fetch('/api/speakers', {
                        method: 'POST',
                        body: new URLSearchParams({ name: targetVoiceEntry.name, adopt_unassigned: 'true' })
                    });
                    if (!createResp.ok) throw new Error('Failed to create speaker');
                    const newSpeaker = await createResp.json();
                    targetSpeakerId = newSpeaker.id;
                    const assignForm = new URLSearchParams();
                    assignForm.append('speaker_id', targetSpeakerId);
                    assignForm.append('variant_name', 'Default');
                    await fetch(`/api/speaker-profiles/${encodeURIComponent(targetVoiceEntry.name)}/assign`, {
                        method: 'POST',
                        body: assignForm
                    });
                }
            }
            const formData = new URLSearchParams();
            formData.append('speaker_id', targetSpeakerId);
            if (state.moveVariantProfile) formData.append('variant_name', state.moveVariantProfile.variant_name || 'Default');
            const resp = await fetch(`/api/speaker-profiles/${encodeURIComponent(state.moveVariantProfile?.name || '')}/assign`, {
                method: 'POST',
                body: formData
            });
            if (resp.ok) {
                state.setIsMoveVariantModalOpen(false);
                state.setMoveVariantProfile(null);
                onRefresh();
                fetchSpeakers();
            } else {
                const err = await resp.json();
                state.handleRequestConfirm({
                    title: 'Move Failed',
                    message: formatError(err, 'An unknown error occurred.'),
                    onConfirm: () => {},
                    isAlert: true
                });
            }
        } catch (err: any) {
            state.handleRequestConfirm({
                title: 'Move Failed',
                message: err.message || 'An error occurred.',
                onConfirm: () => {},
                isAlert: true
            });
        } finally {
            state.setIsMovingVariant(false);
        }
    };

    const handleConfirmExportVoice = async () => {
        const name: string | null = state.exportVoiceName;
        if (!name) return;
        const includeSourceWavs = state.includeSourceWavs;
        state.setExportVoiceName(null);
        state.setIncludeSourceWavs(false);
        try {
            downloadBlob(await api.exportVoiceBundle(name, includeSourceWavs), `${name}.voice.zip`);
        } catch (err) {
            console.error('Failed to export voice', name, err);
            emitToast(`Couldn't export ${name}`, undefined, { tone: 'error', detail: err instanceof Error ? err.message : undefined });
        }
    };

    const handleImportVoiceBundle = async (file: File | null) => {
        if (!file) return;
        state.setIsImportingVoice(true);
        try {
            const result = await api.importVoiceBundle(file);
            await Promise.all([Promise.resolve(onRefresh()), fetchSpeakers()]);
            state.handleRequestConfirm({
                title: 'Voice Imported',
                message: result.was_renamed
                    ? `Imported "${result.original_voice_name}" as "${result.voice_name}".`
                    : `Imported "${result.voice_name}".`,
                onConfirm: () => {},
                isAlert: true
            });
        } catch (err: any) {
            state.handleRequestConfirm({
                title: 'Import Failed',
                message: err?.message || 'The selected voice bundle could not be imported.',
                onConfirm: () => {},
                isAlert: true
            });
        } finally {
            state.setIsImportingVoice(false);
            if (state.importInputRef.current) state.importInputRef.current.value = '';
        }
    };

    return {
        handleCreateVoice,
        handleRenameSpeaker,
        handleAddVariant,
        handleMoveVariant,
        handleConfirmExportVoice,
        handleImportVoiceBundle
    };
}
