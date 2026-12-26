import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Upload, X, FileAudio, CheckCircle2, AlertCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface SelectedFile {
    file: File;
    id: string;
    status: 'valid' | 'warning';
    warnings: string[];
    duration?: string;
}

// The backend reads WAV samples only; anything else would be stored and then
// silently ignored (#520), so the dropzone takes WAV alone.
const SAMPLE_ACCEPT = '.wav,audio/wav,audio/x-wav';
const isWavFile = (file: File) => file.name.toLowerCase().endsWith('.wav');

interface VoiceDropzoneProps {
    files?: File[];
    onFilesChange: (files: File[]) => void;
}

export const VoiceDropzone: React.FC<VoiceDropzoneProps> = ({ files = [], onFilesChange }) => {
    const [selectedFiles, setSelectedFiles] = useState<SelectedFile[]>([]);
    const [isDragging, setIsDragging] = useState(false);
    const [skippedMessage, setSkippedMessage] = useState<string | null>(null);
    // The list as last committed. The parent is told outside a state updater:
    // React may run an updater more than once, which could replay an old list.
    const selectedRef = useRef<SelectedFile[]>([]);
    const commitSelected = useCallback((updated: SelectedFile[]) => {
        selectedRef.current = updated;
        setSelectedFiles(updated);
        onFilesChange(updated.map(sf => sf.file));
    }, [onFilesChange]);

    // Clear the list when the parent clears its files. Only a change from some
    // files to none counts: a parent that never passes files (the default is a
    // fresh empty array each render) must not wipe each pick as it lands.
    const parentFileCount = useRef(files.length);
    useEffect(() => {
        if (parentFileCount.current > 0 && files.length === 0) {
            selectedRef.current = [];
            setSelectedFiles([]);
        }
        parentFileCount.current = files.length;
    }, [files.length]);

    const formatDuration = (seconds: number) => {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    };

    const validateFile = async (file: File): Promise<SelectedFile> => {
        const warnings: string[] = [];
        let durationStr = '...';

        const objectUrl = URL.createObjectURL(file);
        try {
            const audio = new Audio(objectUrl);
            await new Promise((resolve) => {
                audio.onloadedmetadata = () => {
                    durationStr = formatDuration(audio.duration);
                    if (audio.duration < 3) warnings.push('Too short');
                    if (audio.duration > 15) warnings.push('Too long');
                    resolve(null);
                };
                audio.onerror = () => resolve(null);
            });
        } catch (e) {
            console.error('Failed to get audio duration', e);
        } finally {
            // The element only needed the URL to read the duration.
            URL.revokeObjectURL(objectUrl);
        }

        if (file.size > 10 * 1024 * 1024) warnings.push('Large file size');

        return {
            file,
            id: Math.random().toString(36).substring(7),
            status: warnings.length > 0 ? 'warning' : 'valid',
            warnings,
            duration: durationStr
        };
    };

    const handleFiles = useCallback(async (files: FileList | null) => {
        if (!files) return;
        
        const allFiles = Array.from(files);
        const audioFiles = allFiles.filter(isWavFile);
        const skipped = allFiles.filter(f => !isWavFile(f));
        setSkippedMessage(skipped.length > 0
            ? `Only WAV files work as voice samples. Skipped: ${skipped.map(f => f.name).join(', ')}`
            : null);

        const newFiles = await Promise.all(audioFiles.map(validateFile));
        if (newFiles.length === 0) return;
        commitSelected([...selectedRef.current, ...newFiles]);
    }, [commitSelected]);

    const removeFile = (id: string) => {
        commitSelected(selectedRef.current.filter(f => f.id !== id));
    };

    const onDrop = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
        handleFiles(e.dataTransfer.files);
    };

    return (
        <div className="input-group">
            <label>Voice Samples</label>
            
            <div
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={onDrop}
                onClick={() => document.getElementById('voice-upload-input')?.click()}
                className="voice-dropzone"
                style={{
                    border: `2px dashed ${isDragging ? 'var(--action-primary)' : 'var(--border)'}`,
                    background: isDragging ? 'var(--accent-glow)' : 'var(--surface-light)',
                }}
            >
                <input
                    id="voice-upload-input"
                    type="file"
                    multiple
                    accept={SAMPLE_ACCEPT}
                    onChange={(e) => handleFiles(e.target.files)}
                    style={{ display: 'none' }}
                />
                <div className="icon-circle" style={{ width: '48px', height: '48px', background: 'var(--accent-glow)' }}>
                    <Upload size={24} color="var(--action-primary)" />
                </div>
                <div>
                    <p style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Drop audio samples here, or <span style={{ color: 'var(--action-primary)' }}>Browse</span></p>
                    <p style={{ fontSize: 'var(--type-caption)', color: 'var(--text-muted)', marginTop: '4px' }}>WAV files only</p>
                </div>

                <AnimatePresence>
                    {isDragging && (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            style={{
                                position: 'absolute',
                                inset: -2,
                                background: 'var(--accent-glow)',
                                backdropFilter: 'blur(2px)',
                                borderRadius: 'var(--radius-card)',
                                border: '2px solid var(--action-primary)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                zIndex: 'var(--z-sticky)',
                                pointerEvents: 'none'
                            }}
                        >
                            <motion.div
                                animate={{ scale: [1, 1.1, 1] }}
                                transition={{ repeat: Infinity, duration: 1.5 }}
                                style={{
                                    background: 'var(--surface)',
                                    padding: '1.5rem 2.5rem',
                                    borderRadius: 'var(--radius-button)',
                                    boxShadow: 'var(--shadow-xl)',
                                    border: '1px solid var(--border)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '12px'
                                }}
                            >
                                <Upload size={24} color="var(--action-primary)" />
                                <span style={{ fontWeight: 700, color: 'var(--action-primary)' }}>Drop to Upload</span>
                            </motion.div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {skippedMessage && (
                <p role="alert" style={{ marginTop: '8px', fontSize: 'var(--type-caption)', color: 'var(--warning-text)' }}>
                    {skippedMessage}
                </p>
            )}

            <AnimatePresence>
                {selectedFiles.length > 0 && (
                    <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column', gap: '8px' }}
                    >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                            <span style={{ fontSize: 'var(--type-caption)', fontWeight: 600, color: 'var(--text-secondary)' }}>
                                {selectedFiles.length} {selectedFiles.length === 1 ? 'file' : 'files'} selected
                            </span>
                        </div>
                        {selectedFiles.map((sf) => (
                            <motion.div
                                key={sf.id}
                                layout
                                initial={{ x: -10, opacity: 0 }}
                                animate={{ x: 0, opacity: 1 }}
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '12px',
                                    padding: '8px 12px',
                                    background: 'var(--surface)',
                                    border: '1px solid var(--border)',
                                    borderRadius: 'var(--radius-button)',
                                    fontSize: 'var(--type-callout)'
                                }}
                            >
                                <FileAudio size={16} color="var(--action-primary)" />
                                <span style={{ flex: 1, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {sf.file.name}
                                </span>
                                {sf.duration && (
                                    <span style={{ fontSize: 'var(--type-caption)', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                                        {sf.duration}
                                    </span>
                                )}
                                {sf.status === 'warning' && (
                                    <div title={sf.warnings.join(', ')} style={{ color: 'var(--warning)' }}>
                                        <AlertCircle size={14} />
                                    </div>
                                )}
                                <button
                                    onClick={(e) => { e.stopPropagation(); removeFile(sf.id); }}
                                    className="btn-ghost"
                                    style={{ padding: '4px', borderRadius: '4px' }}
                                >
                                    <X size={14} />
                                </button>
                            </motion.div>
                        ))}
                    </motion.div>
                )}
            </AnimatePresence>

            <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                marginTop: '12px',
                padding: '8px 12px',
                background: 'var(--as-info-tint)',
                borderRadius: 'var(--radius-button)',
                border: '1px solid var(--accent-glow)'
            }}>
                <CheckCircle2 size={14} color="var(--action-primary)" />
                <span style={{ fontSize: 'var(--type-caption)', color: 'var(--text-secondary)', fontWeight: 500 }}>
                    Best results: 3–5 clean samples, 6–10 seconds each.
                </span>
            </div>
        </div>
    );
};
