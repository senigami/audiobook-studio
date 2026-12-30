import { isDelegationOnly } from '@/pages/Engines/components/engineStatus';
import React, { useRef } from 'react';
import { motion } from 'framer-motion';
import { GlassInput } from '@/components/forms/GlassInput';
import { VoiceDropzone } from '@/components/forms/VoiceDropzone';
import SearchableSelect from '@/components/forms/SearchableSelect';
import type { TtsEngine, VoiceEngine } from '@/types';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { StockVoicePicker } from './StockVoicePicker';

/** Engines a voice can be made with. */
const canVoice = (e: TtsEngine): boolean => e.enabled && !isDelegationOnly(e);

const hasStockVoices = (engines: TtsEngine[], engine: VoiceEngine): boolean =>
    Boolean(engines.find(e => e.engine_id === engine)?.behavior?.features?.includes('stock_voices'));

const engineSelectStyle: React.CSSProperties = {
    width: '100%',
    padding: '10px 14px',
    borderRadius: '12px',
    background: 'var(--surface-alt)',
    border: '1px solid var(--border)',
    color: 'var(--text-primary)',
    fontSize: 'var(--type-callout)',
    outline: 'none',
    cursor: 'pointer'
};

interface NewVoiceModalProps {
    isOpen: boolean;
    onClose: () => void;
    value: string;
    onChange: (val: string) => void;
    engine: VoiceEngine;
    onEngineChange: (val: VoiceEngine) => void;
    engines?: TtsEngine[];
    onSubmit: () => void;
    isCreating: boolean;
    sampleFiles?: File[];
    onSampleFilesChange?: (files: File[]) => void;
    voiceId?: string;
    onVoiceIdChange?: (id: string) => void;
}

export const NewVoiceModal: React.FC<NewVoiceModalProps> = ({ isOpen, onClose, value, onChange, engine, onEngineChange, engines = [], onSubmit, isCreating, sampleFiles = [], onSampleFilesChange, voiceId = '', onVoiceIdChange }) => {
    const dialogRef = useRef<HTMLDivElement>(null);
    useFocusTrap(dialogRef, isOpen, onClose);
    if (!isOpen) return null;
    const stockVoices = hasStockVoices(engines, engine) && Boolean(onVoiceIdChange);
    return (
        <div className="voice-modal-overlay">
            <motion.div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="new-voice-title"
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="voice-modal-panel"
                style={{ width: 'min(520px, calc(100vw - 2rem))' }}
            >
                <h3 id="new-voice-title" className="voice-modal-title">Create New Voice</h3>
                <p className="voice-modal-subtitle">
                    Give your voice a name and optionally upload samples now. You can also add samples after creation.
                </p>

                <div className="voice-modal-field-group">
                    <label htmlFor="new-voice-name" className="voice-modal-field-label">VOICE NAME</label>
                    <GlassInput
                        id="new-voice-name"
                        autoFocus
                        placeholder="e.g. Victor the Vampire"
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && value.trim()) {
                                onSubmit();
                            }
                        }}
                    />
                </div>

                <div className="voice-modal-field-group">
                    <label htmlFor="new-voice-engine" className="voice-modal-field-label">ENGINE</label>
                    <select id="new-voice-engine" value={engine} onChange={(e) => onEngineChange(e.target.value as VoiceEngine)} style={engineSelectStyle}>
                        {engines.filter(canVoice).length === 0 ? (
                            <option value="">No enabled engines available</option>
                        ) : (
                            <>
                                {engines.filter(canVoice).map((e, idx) => (
                                    <option key={`${e.engine_id}-${idx}`} value={e.engine_id}>{e.display_name} {e.status !== 'ready' ? '(🚫 Needs Setup)' : ''}</option>
                                ))}
                            </>
                        )}
                    </select>
                </div>

                {stockVoices && onVoiceIdChange && (
                    <div className="voice-modal-field-group">
                        <label className="voice-modal-field-label">VOICE</label>
                        <StockVoicePicker engineId={engine} value={voiceId} onChange={onVoiceIdChange} />
                    </div>
                )}

                {!stockVoices && onSampleFilesChange && (
                    <div style={{ marginBottom: 'var(--space-5)' }}>
                        <VoiceDropzone
                            files={sampleFiles}
                            onFilesChange={onSampleFilesChange}
                        />
                    </div>
                )}

                <div className="voice-modal-button-row">
                    <button onClick={onClose} className="btn-ghost voice-modal-btn">Cancel</button>
                    <button
                        disabled={!value.trim() || isCreating}
                        onClick={onSubmit}
                        className="btn-primary voice-modal-btn"
                    >
                        {isCreating ? 'Creating...' : 'Create Voice'}
                    </button>
                </div>
            </motion.div>
        </div>
    );
};

interface RenameVoiceModalProps {
    isOpen: boolean;
    onClose: () => void;
    originalName: string;
    value: string;
    onChange: (val: string) => void;
    onSubmit: () => void;
    isRenaming: boolean;
}

export const RenameVoiceModal: React.FC<RenameVoiceModalProps> = ({ isOpen, onClose, originalName, value, onChange, onSubmit, isRenaming }) => {
    const dialogRef = useRef<HTMLDivElement>(null);
    useFocusTrap(dialogRef, isOpen, onClose);
    if (!isOpen) return null;
    return (
        <div className="voice-modal-overlay">
            <motion.div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="rename-voice-title"
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="voice-modal-panel"
                style={{ width: 'min(400px, calc(100vw - 2rem))' }}
            >
                <h3 id="rename-voice-title" className="voice-modal-title">
                    Rename Voice: <span style={{ color: 'var(--action-primary)' }}>{originalName}</span>
                </h3>
                <p className="voice-modal-subtitle">
                    Update the name for this voice. This will also update the prefix for all its variants.
                </p>

                <div className="voice-modal-field-group">
                    <label htmlFor="rename-voice-name" className="voice-modal-field-label">NEW NAME</label>
                    <GlassInput
                        id="rename-voice-name"
                        autoFocus
                        placeholder="e.g. Victor the Vampire"
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && value.trim() && !isRenaming) {
                                onSubmit();
                            }
                        }}
                    />
                </div>

                <div className="voice-modal-button-row">
                    <button onClick={onClose} className="btn-ghost voice-modal-btn">Cancel</button>
                    <button
                        disabled={!value.trim() || isRenaming}
                        onClick={onSubmit}
                        className="btn-primary voice-modal-btn"
                    >
                        {isRenaming ? 'Renaming...' : 'Rename Voice'}
                    </button>
                </div>
            </motion.div>
        </div>
    );
};

interface AddVariantModalProps {
    isOpen: boolean;
    onClose: () => void;
    speakerName: string;
    value: string;
    onChange: (val: string) => void;
    engine: VoiceEngine;
    onEngineChange: (val: VoiceEngine) => void;
    engines?: TtsEngine[];
    onSubmit: () => void;
    isAdding: boolean;
    voiceId?: string;
    onVoiceIdChange?: (id: string) => void;
}

export const AddVariantModal: React.FC<AddVariantModalProps> = ({ isOpen, onClose, speakerName, value, onChange, engine, onEngineChange, engines = [], onSubmit, isAdding, voiceId = '', onVoiceIdChange }) => {
    const dialogRef = useRef<HTMLDivElement>(null);
    useFocusTrap(dialogRef, isOpen, onClose);
    if (!isOpen) return null;
    return (
        <div className="voice-modal-overlay">
            <motion.div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="add-variant-title"
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="voice-modal-panel"
                style={{ width: 'min(400px, calc(100vw - 2rem))' }}
            >
                <h3 id="add-variant-title" className="voice-modal-title">Add Variant</h3>
                <p className="voice-modal-subtitle">
                    Create a new variant for voice <span style={{ color: 'var(--action-primary)', fontWeight: 700 }}>"{speakerName}"</span>.
                </p>

                <div className="voice-modal-field-group">
                    <label htmlFor="add-variant-name" className="voice-modal-field-label">VARIANT NAME</label>
                    <GlassInput
                        id="add-variant-name"
                        autoFocus
                        placeholder="e.g. Variant 2"
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && value.trim() && !isAdding) {
                                onSubmit();
                            }
                        }}
                    />
                </div>

                <div className="voice-modal-field-group">
                    <label htmlFor="add-variant-engine" className="voice-modal-field-label">ENGINE</label>
                    <select id="add-variant-engine" value={engine} onChange={(e) => onEngineChange(e.target.value as VoiceEngine)} style={engineSelectStyle}>
                        {engines.filter(canVoice).length === 0 ? (
                            <option value="">No enabled engines available</option>
                        ) : (
                            <>
                                {engines.filter(canVoice).map((e, idx) => (
                                    <option key={`${e.engine_id}-${idx}`} value={e.engine_id}>{e.display_name} {e.status !== 'ready' ? '(🚫 Needs Setup)' : ''}</option>
                                ))}
                            </>
                        )}
                    </select>
                </div>

                {hasStockVoices(engines, engine) && onVoiceIdChange && (
                    <div className="voice-modal-field-group">
                        <label className="voice-modal-field-label">VOICE</label>
                        <StockVoicePicker engineId={engine} value={voiceId} onChange={onVoiceIdChange} />
                    </div>
                )}

                <div className="voice-modal-button-row">
                    <button onClick={onClose} className="btn-ghost voice-modal-btn">Cancel</button>
                    <button
                        disabled={!value.trim() || isAdding}
                        onClick={onSubmit}
                        className="btn-primary voice-modal-btn"
                    >
                        {isAdding ? 'Adding...' : 'Add Variant'}
                    </button>
                </div>
            </motion.div>
        </div>
    );
};

interface MoveVariantModalProps {
    isOpen: boolean;
    onClose: () => void;
    variantName: string;
    speakers: { id: string, name: string }[];
    selectedSpeakerId: string;
    onSelectSpeaker: (id: string) => void;
    onSubmit: () => void;
    isMoving: boolean;
}

export const MoveVariantModal: React.FC<MoveVariantModalProps> = ({ 
    isOpen, onClose, variantName, speakers, selectedSpeakerId, onSelectSpeaker, onSubmit, isMoving
}) => {
    const dialogRef = useRef<HTMLDivElement>(null);
    useFocusTrap(dialogRef, isOpen, onClose);
    if (!isOpen) return null;
    return (
        <div className="voice-modal-overlay">
            <motion.div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="move-variant-title"
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="voice-modal-panel"
                style={{ width: 'min(440px, calc(100vw - 2rem))' }}
            >
                <h3 id="move-variant-title" className="voice-modal-title">Move Variant</h3>
                <p className="voice-modal-subtitle">
                    Move <span style={{ color: 'var(--action-primary)', fontWeight: 700 }}>"{variantName}"</span> to another speaker profile.
                </p>

                <div className="voice-modal-field-group">
                    <label className="voice-modal-field-label">SELECT TARGET SPEAKER</label>
                    <SearchableSelect
                        options={speakers}
                        value={selectedSpeakerId || 'none'}
                        onChange={(val) => onSelectSpeaker(val === 'none' ? '' : val)}
                        placeholder="Select a speaker..."
                        noneLabel="Select a speaker..."
                        showCreateNew={false}
                    />
                </div>

                <div className="voice-modal-button-row">
                    <button onClick={onClose} className="btn-ghost voice-modal-btn">Cancel</button>
                    <button
                        disabled={!selectedSpeakerId || isMoving}
                        onClick={onSubmit}
                        className="btn-primary voice-modal-btn"
                    >
                        {isMoving ? 'Moving...' : 'Move Variant'}
                    </button>
                </div>
            </motion.div>
        </div>
    );
};
