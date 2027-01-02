/**
 * VoiceProvenance.tsx: where a voice came from and went on Hugging Face, as
 * read-only inset rows. Renders nothing for a voice with no record.
 */
import React from 'react';
import { ExternalLink } from '@/components/ui/ExternalLink';
import type { HubRecord, VoiceMetadata } from '@/types';

const Group: React.FC<{ label: string; record: HubRecord }> = ({ label, record }) => (
    <div className="inset-group voice-provenance">
        <div className="inset-row">
            <span className="inset-row__label">{label}</span>
            <span className="inset-row__value">
                <span>
                    <ExternalLink href={`https://huggingface.co/${record.repo_id}`}>{record.repo_id}</ExternalLink>
                </span>
            </span>
        </div>
        <div className="inset-row">
            <span className="inset-row__label">Revision</span>
            <span className="inset-row__value voice-provenance__revision">{record.revision ?? 'Not recorded'}</span>
        </div>
        <div className="inset-row">
            <span className="inset-row__label">License</span>
            <span className="inset-row__value">{record.license ?? 'Not stated'}</span>
        </div>
    </div>
);

export const VoiceProvenance: React.FC<{ metadata: VoiceMetadata | null }> = ({ metadata }) => {
    const hub = metadata?.provenance?.hub;
    if (!hub?.imported && !hub?.published) return null;
    return (
        <section>
            <h3 className="inset-heading">Hugging Face</h3>
            {hub.imported && <Group label="Imported from" record={hub.imported} />}
            {hub.published && <Group label="Published to" record={hub.published} />}
        </section>
    );
};
