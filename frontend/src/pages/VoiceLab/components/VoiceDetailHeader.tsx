/**
 * VoiceDetailHeader.tsx: the voice editor's header (M4, #548), as in
 * Contacts' card: avatar, name, where the voice is used, and the primary
 * action (Play sample). Everything else is in one More menu: Build, Rename,
 * the icon (upload, copy prompt), Export, Publish, Set as app default and
 * Delete. An image dropped on the avatar still uploads as the icon.
 */
import React, { useEffect, useState } from 'react';
import {
    AlertCircle, ArrowLeft, ClipboardCopy, Download, FileEdit, Hammer, ImagePlus, Loader2,
    Pause, Play, Star, Trash2, UploadCloud,
} from 'lucide-react';
import type { SpeakerProfile, TtsEngine, VoiceMetadata } from '@/types';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { useIconUpload } from '@/pages/Voices/components/metadata/IconUpload';
import { IconCropModal } from '@/pages/Voices/components/metadata/IconCropModal';
import { VoiceAvatar } from '@/pages/Voices/components/VoiceList';
import { getPrimaryCta, getVoicePhase } from '@/pages/Voices/voicePhase';
import { usePlayerBus, loadAndPlay, pause as pauseBus } from '@/store/playerBus';
import { emitToast } from '@/utils/toast';
import { isVoiceProfileSelectable, getVoiceProfileEngine } from '@/utils/voiceProfiles';
import { firstStartReason, voiceEngineEntry } from '@/utils/firstStart';

export interface VoiceDetailHeaderProps {
    voiceId: string;
    /** The voice folder's id for icon requests; defaults to voiceId. */
    manifestId?: string;
    name: string;
    metadata: VoiceMetadata | null;
    profiles: SpeakerProfile[];
    engines: TtsEngine[];
    buildingProfiles: Record<string, boolean>;
    /** Books that use this voice; null while unknown. */
    usageCount: number | null;
    onBuildNow: (name: string, files: File[], speakerId?: string, variantName?: string) => Promise<boolean>;
    onRename: () => void;
    onExport: () => void;
    onPublish: () => void;
    onSetDefault: (profileName: string) => void;
    onDelete: () => void;
    /** Phone width: back to the list. */
    onBack?: () => void;
}

export function usageLabel(count: number | null): string | null {
    if (count === null) return null;
    if (count === 0) return 'Not used in a book yet';
    return count === 1 ? 'Used in 1 book' : `Used in ${count} books`;
}

export const VoiceDetailHeader: React.FC<VoiceDetailHeaderProps> = ({
    voiceId,
    manifestId = voiceId,
    name,
    metadata,
    profiles,
    engines,
    buildingProfiles,
    usageCount,
    onBuildNow,
    onRename,
    onExport,
    onPublish,
    onSetDefault,
    onDelete,
    onBack,
}) => {
    // A just-uploaded icon has the same URL as the old one, so bump a version
    // to make the browser fetch it again.
    const [iconVersion, setIconVersion] = useState(0);
    const [iconUploadError, setIconUploadError] = useState<string | null>(null);
    useEffect(() => {
        setIconVersion(0);
        setIconUploadError(null);
    }, [voiceId]);

    const {
        uploading: iconUploading,
        cropFile,
        setCropFile,
        isDragging,
        copyError,
        inputRef: iconInputRef,
        handleCopyPrompt,
        handleInputChange: handleIconInputChange,
        handleDragOver: handleIconDragOver,
        handleDragLeave: handleIconDragLeave,
        handleDrop: handleIconDrop,
        handleCropped,
    } = useIconUpload({
        voiceId: manifestId,
        metadata,
        onSuccess: () => {
            setIconUploadError(null);
            setIconVersion(v => v + 1);
        },
        onError: (msg) => setIconUploadError(msg),
    });

    const hasIcon = Boolean(metadata?.image) || iconVersion > 0;
    const iconSrc = iconVersion > 0
        ? `/api/voices/${encodeURIComponent(manifestId)}/icon?v=${iconVersion}`
        : null;

    // The variant that speaks for the voice: the app default if it can speak,
    // else the first that can, else the first.
    const speakingProfile =
        profiles.find(p => p.is_default && isVoiceProfileSelectable(p, engines)) ||
        profiles.find(p => isVoiceProfileSelectable(p, engines)) ||
        profiles[0];
    const canSpeak = speakingProfile ? isVoiceProfileSelectable(speakingProfile, engines) : false;
    const phase = getVoicePhase(profiles, engines, buildingProfiles);
    const cta = getPrimaryCta(phase);
    const isBuilding = phase === 'building';
    const previewUrl = speakingProfile?.preview_url ?? null;
    const playerBus = usePlayerBus();
    const isPlaying = playerBus.scope === 'preview' && playerBus.audioUrl === previewUrl && playerBus.playing;
    const needsBuild = !previewUrl && cta.intent === 'build' && canSpeak;
    const appDefault = profiles.find(p => p.is_default);

    const queueBuild = () => {
        if (isBuilding || !speakingProfile) return;
        onBuildNow(speakingProfile.name, [], voiceId.startsWith('unassigned-') ? undefined : voiceId, speakingProfile.variant_name || undefined)
            .then(ok => {
                if (ok) emitToast(`Queued build for ${name}`);
            });
    };

    // Play's job is to play; only with no audio yet does it build instead.
    const handlePlay = () => {
        if (isBuilding) return;
        if (needsBuild) {
            queueBuild();
            return;
        }
        if (!previewUrl) return;
        if (isPlaying) pauseBus();
        else loadAndPlay({ scope: 'preview', title: name, subtitle: 'Voice sample', audioUrl: previewUrl });
    };

    const playLabel = isBuilding ? 'Building…' : needsBuild ? 'Build voice' : isPlaying ? 'Pause sample' : 'Play sample';
    const PlayIcon = isBuilding ? Loader2 : needsBuild ? Hammer : isPlaying ? Pause : Play;
    const usage = usageLabel(usageCount);

    return (
        <header className="voice-detail-header">
            {onBack && (
                <button type="button" className="btn-ghost voice-detail-header__back" onClick={onBack}>
                    <ArrowLeft size={14} aria-hidden="true" /> Voices
                </button>
            )}
            <div className="voice-detail-header__identity">
                <div
                    className={`voice-detail-header__avatar${isDragging ? ' voice-detail-header__avatar--drop' : ''}`}
                    onDragOver={handleIconDragOver}
                    onDragLeave={handleIconDragLeave}
                    onDrop={handleIconDrop}
                    data-testid="voice-detail-avatar"
                >
                    <VoiceAvatar voiceId={manifestId} name={name} hasImage={hasIcon} size="header" src={iconSrc} />
                </div>
                <div className="voice-detail-header__title">
                    <h2 className="voice-detail-header__name">{name}</h2>
                    {usage && <span className="voice-detail-header__usage">{usage}</span>}
                </div>
                <div className="voice-detail-header__actions">
                    <button
                        type="button"
                        className="btn-primary voice-detail-header__play"
                        onClick={handlePlay}
                        disabled={isBuilding || (!previewUrl && !needsBuild)}
                        title={!canSpeak ? firstStartReason(voiceEngineEntry(getVoiceProfileEngine(speakingProfile), engines)) ?? "This voice's engine is off" : undefined}
                    >
                        <PlayIcon size={14} aria-hidden="true" className={isBuilding ? 'animate-spin' : undefined} />
                        {playLabel}
                    </button>
                    <ActionMenu
                        entityLabel={name}
                        items={[
                            {
                                label: isBuilding ? 'Building…' : 'Build voice',
                                icon: Hammer,
                                disabled: isBuilding || !speakingProfile || !canSpeak,
                                onClick: queueBuild,
                            },
                            { label: 'Rename voice…', icon: FileEdit, onClick: onRename },
                            { isDivider: true },
                            {
                                label: iconUploading ? 'Uploading icon…' : hasIcon ? 'Replace icon…' : 'Upload icon…',
                                icon: ImagePlus,
                                disabled: iconUploading,
                                onClick: () => iconInputRef.current?.click(),
                            },
                            {
                                label: 'Copy icon prompt',
                                icon: ClipboardCopy,
                                onClick: () => {
                                    void handleCopyPrompt().then(ok => {
                                        if (ok) emitToast('Icon prompt copied');
                                    });
                                },
                            },
                            { isDivider: true },
                            { label: 'Export voice…', icon: Download, onClick: onExport },
                            { label: 'Publish to Hugging Face…', icon: UploadCloud, disabled: !metadata?.name, onClick: onPublish },
                            {
                                label: appDefault ? 'App default voice' : 'Set as app default',
                                icon: Star,
                                disabled: Boolean(appDefault) || !speakingProfile,
                                onClick: () => speakingProfile && onSetDefault(speakingProfile.name),
                            },
                            { isDivider: true },
                            { label: 'Delete voice', icon: Trash2, isDestructive: true, onClick: onDelete },
                        ]}
                    />
                </div>
            </div>
            {isDragging && <p className="metadata-field-hint">Drop to use as the icon</p>}
            {copyError && <span role="alert" className="metadata-icon-upload__copy-error">{copyError}</span>}
            {iconUploadError && (
                <div className="metadata-editor-modal__icon-error" role="alert">
                    <AlertCircle size={14} aria-hidden="true" />
                    {iconUploadError}
                </div>
            )}
            <input
                ref={iconInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                aria-label="Upload voice icon"
                style={{ display: 'none' }}
                onChange={handleIconInputChange}
            />
            {cropFile && (
                <IconCropModal file={cropFile} onCancel={() => setCropFile(null)} onCropped={handleCropped} />
            )}
        </header>
    );
};
