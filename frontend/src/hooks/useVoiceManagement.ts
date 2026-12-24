import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { usePendingDeletes } from '@/hooks/usePendingDeletes';
import type { Speaker, SpeakerProfile, Job, VoiceEngine } from '@/types';
import { emitToast } from '@/utils/toast';

export interface VoiceDeleteTarget {
    id: string;
    name: string;
    profiles: Pick<SpeakerProfile, 'name'>[];
}

export function useVoiceManagement(
    onRefresh: () => void, 
    speakerProfiles: SpeakerProfile[],
    requestConfirm: (config: { 
        title: string; 
        message: string; 
        onConfirm: () => void; 
        isDestructive?: boolean; 
        isAlert?: boolean; 
    }) => void,
    jobs: Record<string, Job> = {}
) {
    const [allSpeakers, setSpeakers] = useState<Speaker[]>([]);
    // True once the first /api/speakers answer (or failure) is in: until then
    // every profile would group as "Unassigned".
    const [speakersLoaded, setSpeakersLoaded] = useState(false);
    const { hiddenIds: hiddenKeys, schedule: scheduleDelete } = usePendingDeletes();
    const speakers = useMemo(() => allSpeakers.filter(s => !hiddenKeys.has(s.id)), [allSpeakers, hiddenKeys]);
    // Map of profileName -> jobId for in-flight build jobs
    const [buildingProfiles, setBuildingProfiles] = useState<Record<string, string | true>>({});
    const hasSeenJobSnapshot = useRef(false);
    // Keep the local "building" map in sync with the authoritative jobs snapshot.
    // We preserve optimistic local entries until the server confirms completion,
    // but clear everything once an established job snapshot goes empty.
    //
    // Bug fix (owner-reported, 2026-07-16): this used to be two separate
    // `useEffect`s both watching `[jobs]` -- one that added in-flight jobs
    // AND silently cleared terminal ones, another that cleared terminal jobs
    // AND called onRefresh(). Both fired in the same commit, in declaration
    // order, via the functional setState form, so the first effect's cleanup
    // always removed a just-completed job's entry before the second effect's
    // updater ever ran -- its "was this job still tracked as building"
    // check always saw it already gone, so onRefresh() never fired. The
    // profile list (and its `is_new`/`is_rebuild_required` flags) then never
    // refreshed after a rebuild finished, until something unrelated happened
    // to refetch it. Merged into one effect so add/clear/refresh cannot race.
    useEffect(() => {
        const jobValues = Object.values(jobs);
        const snapshotIsEmpty = jobValues.length === 0;

        setBuildingProfiles(prev => {
            if (snapshotIsEmpty) {
                if (hasSeenJobSnapshot.current && Object.keys(prev).length > 0) {
                    return {};
                }
                return prev;
            }

            hasSeenJobSnapshot.current = true;

            const updated = { ...prev };
            let changed = false;

            for (const job of jobValues) {
                if (
                    job.engine === 'voice_build' &&
                    job.speaker_profile &&
                    (job.status === 'queued' || job.status === 'waiting_for_resources' || job.status === 'preparing' || job.status === 'running')
                ) {
                    if (updated[job.speaker_profile] !== job.id) {
                        updated[job.speaker_profile] = job.id;
                        changed = true;
                    }
                }
            }

            for (const [profileName, jobId] of Object.entries(prev)) {
                if (typeof jobId !== 'string') continue;

                const job = jobs[jobId];
                if (job && (job.status === 'done' || job.status === 'failed' || job.status === 'cancelled' || job.status === 'error')) {
                    delete updated[profileName];
                    changed = true;
                    // Refresh profile list so rebuilt status (including
                    // built_samples / is_new) is shown.
                    onRefresh();
                }
            }

            return changed ? updated : prev;
        });
    }, [jobs, onRefresh]);

    const fetchSpeakers = useCallback(async () => {
        try {
            const resp = await fetch('/api/speakers', { cache: 'no-store' });
            if (resp.ok) {
                const data = await resp.json();
                if (Array.isArray(data)) {
                    setSpeakers(data);
                }
            }
        } catch (e) {
            console.error('Failed to fetch speakers', e);
        } finally {
            setSpeakersLoaded(true);
        }
    }, []);

    useEffect(() => {
        fetchSpeakers();
    }, [fetchSpeakers, speakerProfiles]);

    const formatError = (err: any, fallback: string) => {
        if (!err) return fallback;
        if (err.message) return err.message;
        if (err.detail) {
            if (Array.isArray(err.detail)) {
                return err.detail.map((d: any) => d.msg || JSON.stringify(d)).join(', ');
            }
            return typeof err.detail === 'string' ? err.detail : JSON.stringify(err.detail);
        }
        return fallback;
    };

    const handleSetDefault = async (profileName: string) => {
        try {
            const formData = new URLSearchParams();
            formData.append('name', profileName);
            const resp = await fetch('/api/settings/default-speaker', {
                method: 'POST',
                body: formData
            });
            if (resp.ok) {
                fetchSpeakers();
                onRefresh();
            }
        } catch (error) {
            console.error('Failed to set default voice:', error);
        }
    };

    const handleTest = useCallback(async (name: string) => {
        try {
            const resp = await fetch(`/api/speaker-profiles/${encodeURIComponent(name)}/test`, {
                method: 'POST',
            });
            const result = await resp.json();
            if (result.status === 'ok' || result.status === 'success') {
                if (result.job_id) {
                    setBuildingProfiles(prev => ({ ...prev, [name]: result.job_id }));
                }
            } else {
                requestConfirm({
                    title: 'Test Failed',
                    message: formatError(result, 'An unknown error occurred during the test.'),
                    onConfirm: () => {},
                    isAlert: true
                });
            }
        } catch (err) {
            console.error('Test failed', err);
        }
    }, [requestConfirm]);

    const handleBuildNow = useCallback(async (
        name: string, 
        newFiles: File[], 
        speakerId?: string, 
        variantName?: string
    ) => {
        const formData = new FormData();
        formData.append('name', name);
        if (speakerId) formData.append('speaker_id', speakerId);
        if (variantName) formData.append('variant_name', variantName);
        newFiles.forEach(f => formData.append('files', f));
        
        try {
            const resp = await fetch(`/api/speaker-profiles/${encodeURIComponent(name)}/build`, {
                method: 'POST',
                body: formData
            });
            if (resp.ok) {
                const result = await resp.json();
                const jobId = result.job_id;
                // Track the build job by ID — buildingProfiles will be cleared when the
                // WebSocket signals that job_id is done/failed (watched in the useEffect above)
                setBuildingProfiles(prev => ({ ...prev, [name]: jobId || true }));
                fetchSpeakers();
                return true;
            } else {
                let errorMsg = 'An unknown error occurred during the rebuild process.';
                try {
                    const err = await resp.json();
                    errorMsg = formatError(err, errorMsg);
                } catch (e) {
                    console.error('Failed to parse error response', e);
                }
                
                requestConfirm({
                    title: 'Rebuild Failed',
                    message: errorMsg,
                    onConfirm: () => {},
                    isAlert: true
                });
                return false;
            }
        } catch (e) {
            console.error('Rebuild failed', e);
            return false;
        }
    }, [fetchSpeakers, requestConfirm]);

    const refreshAfterDelete = async () => {
        await fetchSpeakers();
        await Promise.resolve(onRefresh());
    };

    // A real speaker deletes with all its variants in one request. An Unassigned
    // group (no speaker id, or a synthetic `unassigned-*` one) is only a set of
    // loose profiles, so each is deleted, one after the other. Resolves false
    // when any request is refused.
    const deleteVoiceRequest = async (target: VoiceDeleteTarget): Promise<boolean> => {
        const del = (url: string) => fetch(url, { method: 'DELETE' }).then(r => r.ok, () => false);
        if (target.id && !target.id.startsWith('unassigned-')) return del(`/api/speakers/${target.id}`);
        let ok = target.profiles.length > 0;
        for (const p of target.profiles) {
            if (!(await del(`/api/speaker-profiles/${encodeURIComponent(p.name)}`))) ok = false;
        }
        return ok;
    };

    // A voice and its variants leave the list together: hiding only the speaker
    // would drop its profiles into "Unassigned".
    const hideKeys = (target: VoiceDeleteTarget) => [target.id, ...target.profiles.map(p => p.name)];

    const handleDeleteVoice = (target: VoiceDeleteTarget) => {
        const keys = hideKeys(target);
        scheduleDelete(keys[0], {
            alsoHide: keys.slice(1),
            message: `Deleted voice "${target.name}"`,
            failureMessage: `Couldn't delete voice "${target.name}"`,
            run: async () => {
                try {
                    if (!(await deleteVoiceRequest(target))) throw new Error('Delete failed');
                } finally {
                    await refreshAfterDelete();
                }
            },
        });
    };

    const handleDeleteVoices = (targets: VoiceDeleteTarget[]) => {
        if (targets.length === 0) return;
        if (targets.length === 1) return handleDeleteVoice(targets[0]);
        const keys = targets.flatMap(hideKeys);
        const label = `${targets.length} voices`;
        scheduleDelete(`bulk:${keys.join('|')}`, {
            alsoHide: keys,
            message: `Deleted ${label}`,
            failureMessage: `Couldn't delete ${label}`,
            run: async () => {
                try {
                    const results = await Promise.all(targets.map(deleteVoiceRequest));
                    if (results.some(ok => !ok)) throw new Error('Some voices were not deleted');
                } finally {
                    await refreshAfterDelete();
                }
            },
        });
    };

    /** Delete one variant (a speaker profile) by its profile name. */
    const handleDelete = async (name: string, label?: string) => {
        // Deleting a profile has no undo endpoint on the backend, so the
        // row hides now and the DELETE waits for the undo window.
        const display = label || name;
        scheduleDelete(name, {
            message: `Deleted variant "${display}"`,
            failureMessage: `Couldn't delete variant "${display}"`,
            run: async () => {
                const resp = await fetch(`/api/speaker-profiles/${encodeURIComponent(name)}`, {
                    method: 'DELETE',
                });
                if (!resp.ok) throw new Error(`Delete failed (${resp.status})`);
                await refreshAfterDelete();
            },
        });
    };

    const handleUpdateEngine = useCallback(async (name: string, engine: VoiceEngine) => {
        try {
            const formData = new URLSearchParams();
            formData.append('engine', engine);
            const resp = await fetch(`/api/speaker-profiles/${encodeURIComponent(name)}/engine`, {
                method: 'POST',
                body: formData
            });
            if (resp.ok) {
                onRefresh();
                return true;
            }
        } catch (err) {
            console.error('Failed to update profile engine', err);
        }
        return false;
    }, [onRefresh]);

    const handleUpdateReferenceSample = useCallback(async (name: string, sampleName: string | null) => {
        try {
            const formData = new URLSearchParams();
            formData.append('sample_name', sampleName || '');
            const resp = await fetch(`/api/speaker-profiles/${encodeURIComponent(name)}/reference-sample`, {
                method: 'POST',
                body: formData
            });
            if (resp.ok) {
                onRefresh();
                return true;
            }
        } catch (err) {
            console.error('Failed to update reference sample', err);
        }
        return false;
    }, [onRefresh]);

    const handleUpdateSettings = useCallback(async (name: string, settings: Record<string, any>) => {
        try {
            const resp = await fetch(`/api/speaker-profiles/${encodeURIComponent(name)}/settings`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(settings)
            });
            if (resp.ok) {
                onRefresh();
                return true;
            }
            console.error('Failed to update profile settings: non-ok response', resp.status);
            emitToast('Failed to save voice settings — try again.');
        } catch (err) {
            console.error('Failed to update profile settings', err);
            emitToast('Failed to save voice settings — try again.');
        }
        return false;
    }, [onRefresh]);

    // Expose a boolean-compatible version of buildingProfiles for consumers
    const buildingProfilesBool: Record<string, boolean> = Object.fromEntries(
        Object.keys(buildingProfiles).map(k => [k, true])
    );

    return {
        speakers,
        speakersLoaded,
        buildingProfiles: buildingProfilesBool,
        fetchSpeakers,
        handleSetDefault,
        handleTest,
        handleBuildNow,
        handleDelete,
        handleDeleteVoice,
        handleDeleteVoices,
        hiddenKeys,
        handleUpdateEngine,
        handleUpdateReferenceSample,

        handleUpdateSettings,
        formatError
    };
}
