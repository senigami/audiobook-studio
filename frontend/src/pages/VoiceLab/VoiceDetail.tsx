/**
 * VoiceDetail.tsx: the voice editor, the detail column of the Voices page
 * (M4, #548). `/voices/:id` selects it beside the list; at phone width it is
 * the whole page with a back button.
 *
 * Top to bottom: header (avatar, name, usage, Play sample, More), Sound
 * (engine and its status, samples, variants), About and Details (inset
 * grouped label-value rows), then the variant editor (samples, build,
 * engine settings, stock voice picker, test line) for the chosen variant.
 */
import React, { useCallback, useRef, useState } from 'react';
import type { SpeakerProfile, TtsEngine, VoiceMetadata } from '@/types';
import type { VoiceGroup } from '@/hooks/useVoicesData';
import { VoiceDetailHeader } from '@/pages/VoiceLab/components/VoiceDetailHeader';
import { VoiceSoundSection } from '@/pages/VoiceLab/components/VoiceSoundSection';
import { VoiceAboutForm } from '@/pages/VoiceLab/components/VoiceAboutForm';
import { VariantsTab } from '@/pages/VoiceLab/components/VariantsTab';
import { PublishToHuggingFaceModal } from '@/pages/VoiceLab/components/PublishToHuggingFaceModal';
import { VoiceProvenance } from '@/pages/VoiceLab/components/VoiceProvenance';

type ConfirmConfig = { title: string; message: string; onConfirm: () => void; isDestructive?: boolean; isAlert?: boolean };

export interface VoiceDetailProps {
    voice: VoiceGroup;
    metadata: VoiceMetadata | null;
    engines: TtsEngine[];
    testProgress: Record<string, { progress: number; started_at?: number }>;
    buildingProfiles: Record<string, boolean>;
    /** Books that use this voice; null while unknown. */
    usageCount: number | null;
    onRefresh: () => void;
    onBuildNow: (name: string, files: File[], speakerId?: string, variantName?: string) => Promise<boolean>;
    onDeleteVariant: (name: string, label?: string) => void;
    requestConfirm: (config: ConfirmConfig) => void;
    onAddVariant: () => void;
    onMoveVariant: (profile: SpeakerProfile) => void;
    onMetadataSaved: (updated: VoiceMetadata) => void;
    onRename: () => void;
    onExport: () => void;
    onSetDefault: (profileName: string) => void;
    onDelete: () => void;
    onOpenEngines: () => void;
    /** Phone width: back to the list. */
    onBack?: () => void;
}

export const VoiceDetail: React.FC<VoiceDetailProps> = ({
    voice,
    metadata,
    engines,
    testProgress,
    buildingProfiles,
    usageCount,
    onRefresh,
    onBuildNow,
    onDeleteVariant,
    requestConfirm,
    onAddVariant,
    onMoveVariant,
    onMetadataSaved,
    onRename,
    onExport,
    onSetDefault,
    onDelete,
    onOpenEngines,
    onBack,
}) => {
    const [publishOpen, setPublishOpen] = useState(false);
    const variantsRef = useRef<HTMLDivElement>(null);

    const openVariants = useCallback(() => {
        const el = variantsRef.current;
        if (!el) return;
        el.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
        el.focus({ preventScroll: true });
    }, []);

    // An untagged voice still gets a metadata shape to fill in.
    const aboutVoice: VoiceMetadata = metadata ?? { id: voice.id, name: voice.name, is_untagged: true };
    // The voice folder's own id: an Unassigned voice's group id is made up.
    const manifestId = metadata?.id ?? voice.id;

    return (
        <div className="voice-detail" data-testid="voice-detail">
            <VoiceDetailHeader
                voiceId={voice.id}
                manifestId={manifestId}
                name={voice.name}
                metadata={metadata}
                profiles={voice.profiles}
                engines={engines}
                buildingProfiles={buildingProfiles}
                usageCount={usageCount}
                onBuildNow={onBuildNow}
                onRename={onRename}
                onExport={onExport}
                onPublish={() => setPublishOpen(true)}
                onSetDefault={onSetDefault}
                onDelete={onDelete}
                onBack={onBack}
            />

            <VoiceSoundSection
                profiles={voice.profiles}
                engines={engines}
                onOpenEngines={onOpenEngines}
                onOpenVariants={openVariants}
            />

            {/* Keyed on load so the form starts from the real details once they arrive. */}
            <VoiceAboutForm
                key={metadata ? `${voice.id}-loaded` : `${voice.id}-pending`}
                voice={aboutVoice}
                engines={engines}
                onSaved={onMetadataSaved}
            />

            <VoiceProvenance metadata={metadata} />

            <div ref={variantsRef} tabIndex={-1} className="voice-detail__variants" id="voice-variants">
                <VariantsTab
                    speakerName={voice.name}
                    profiles={voice.profiles}
                    engines={engines}
                    buildingProfiles={buildingProfiles}
                    testProgress={testProgress}
                    onRefresh={onRefresh}
                    onBuildNow={onBuildNow}
                    onDeleteVariant={onDeleteVariant}
                    requestConfirm={requestConfirm}
                    onAddVariant={onAddVariant}
                    onMoveVariant={onMoveVariant}
                    attributes={metadata?.attributes}
                />
            </div>

            <PublishToHuggingFaceModal
                isOpen={publishOpen}
                voiceId={manifestId}
                voiceName={metadata?.name ?? voice.name}
                onClose={() => setPublishOpen(false)}
                onPublished={onMetadataSaved}
            />
        </div>
    );
};
