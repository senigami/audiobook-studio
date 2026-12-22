import React, { useRef } from 'react';
import { motion } from 'framer-motion';
import { Trash2, Image as ImageIcon } from 'lucide-react';
import type { Project } from '@/types';
import { emitToast } from '@/utils/toast';
import { parseSeriesPositionInput } from '@/utils/seriesPosition';
import { useFocusTrap } from '@/hooks/useFocusTrap';
export { AddChapterModal } from '@/pages/Book/components/AddChapterModal';

interface EditProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project;
  onSubmit: (data: { name: string; series: string; series_position: number | null; author: string; cover?: File | null }) => void;
  submitting: boolean;
}

export const EditProjectModal: React.FC<EditProjectModalProps> = ({ isOpen, onClose, project, onSubmit, submitting }) => {
  const [data, setData] = React.useState({
    name: project.name,
    series: project.series || '',
    series_position: project.series_position?.toString() || '',
    author: project.author || '',
  });
  const [cover, setCover] = React.useState<File | null>(null);
  const [coverPreview, setCoverPreview] = React.useState<string | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const editCoverInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, isOpen, onClose);

  if (!isOpen) return null;

  const handleFile = (file: File) => {
    setCover(file);
    const reader = new FileReader();
    reader.onloadend = () => setCoverPreview(reader.result as string);
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedSeriesPosition = parseSeriesPositionInput(data.series_position);
    if (parsedSeriesPosition.error) {
      emitToast(parsedSeriesPosition.error);
      return;
    }
    onSubmit({ ...data, series_position: parsedSeriesPosition.value, cover });
  };

  const adjustSeriesPosition = (delta: 1 | -1) => {
    const parsedSeriesPosition = parseSeriesPositionInput(data.series_position);
    if (parsedSeriesPosition.error) {
      return;
    }
    const nextValue = (parsedSeriesPosition.value ?? 0) + delta;
    setData({
      ...data,
      series_position: nextValue > 0 ? String(nextValue) : '',
    });
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--overlay-backdrop)', backdropFilter: 'blur(4px)' }}>
        <motion.div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="edit-project-title" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="glass-panel" style={{ width: '100%', maxWidth: '600px', padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1.5rem', border: '1px solid var(--border)' }}>
            <h3 id="edit-project-title" style={{ fontSize: '1.25rem', fontWeight: 600 }}>Edit Project Details</h3>
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                <div>
                    <label style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: '0.5rem', display: 'block' }}>Project Name *</label>
                    <input autoFocus required value={data.name} onChange={e => setData({...data, name: e.target.value})} style={{ background: 'var(--surface-light)', border: '1px solid var(--border)', color: 'var(--text-primary)', padding: '0.75rem', borderRadius: '8px', width: '100%', outline: 'none' }} />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div>
                        <label style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: '0.5rem', display: 'block' }}>Series (Optional)</label>
                        <input value={data.series} onChange={e => setData({...data, series: e.target.value})} style={{ background: 'var(--surface-light)', border: '1px solid var(--border)', color: 'var(--text-primary)', padding: '0.75rem', borderRadius: '8px', width: '100%', outline: 'none' }} />
                    </div>
                    <div>
                        <label style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: '0.5rem', display: 'block' }}>Author (Optional)</label>
                        <input value={data.author} onChange={e => setData({...data, author: e.target.value})} style={{ background: 'var(--surface-light)', border: '1px solid var(--border)', color: 'var(--text-primary)', padding: '0.75rem', borderRadius: '8px', width: '100%', outline: 'none' }} />
                    </div>
                </div>
                    <div>
                        <label style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: '0.5rem', display: 'block' }}>Series Position (Optional)</label>
                        <div style={{ display: 'flex', alignItems: 'stretch', gap: '0.5rem' }}>
                            <button type="button" className="btn-ghost" onClick={() => adjustSeriesPosition(-1)} aria-label="Decrease series position" style={{ minWidth: '2.5rem' }}>-</button>
                            <input
                                type="text"
                                value={data.series_position}
                                onChange={e => setData({...data, series_position: e.target.value})}
                                inputMode="numeric"
                                placeholder="1"
                                style={{ background: 'var(--surface-light)', border: '1px solid var(--border)', color: 'var(--text-primary)', padding: '0.75rem', borderRadius: '8px', width: '100%', outline: 'none', textAlign: 'center' }}
                            />
                            <button type="button" className="btn-ghost" onClick={() => adjustSeriesPosition(1)} aria-label="Increase series position" style={{ minWidth: '2.5rem' }}>+</button>
                        </div>
                    </div>
                <div>
                    <label style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: '0.5rem', display: 'block' }}>Update Cover Art (Optional)</label>
                    <div style={{ display: 'flex', gap: '1.5rem', alignItems: 'center' }}>
                        <div onClick={() => editCoverInputRef.current?.click()} onDragOver={e => { e.preventDefault(); setIsDragging(true); }} onDragLeave={() => setIsDragging(false)} onDrop={e => { e.preventDefault(); setIsDragging(false); const f = e.dataTransfer.files?.[0]; if (f) handleFile(f); }} style={{ width: '100px', height: '100px', flexShrink: 0, borderRadius: '8px', border: isDragging ? '2px solid var(--action-primary)' : '2px dashed var(--border)', background: isDragging ? 'var(--accent-glow)' : 'var(--surface-light)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', overflow: 'hidden', position: 'relative', transition: 'all 0.2s ease' }}>
                            {coverPreview ? <img src={coverPreview} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="Preview" /> : <div style={{ textAlign: 'center' }}><ImageIcon size={20} style={{ opacity: 0.5 }} /><p style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>{isDragging ? 'Drop' : 'New Cover'}</p></div>}
                        </div>
                        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            <input type="file" ref={editCoverInputRef} onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); }} accept="image/*" style={{ display: 'none' }} />
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                <button type="button" onClick={() => editCoverInputRef.current?.click()} className="btn-ghost" style={{ border: '1px solid var(--border)', padding: '0.5rem 1rem', fontSize: '0.85rem' }}>Choose File...</button>
                                {cover && <button type="button" onClick={() => { setCover(null); setCoverPreview(null); }} className="btn-danger" style={{ padding: '0.5rem' }}><Trash2 size={16} /></button>}
                            </div>
                        </div>
                    </div>
                </div>
                <div style={{ display: 'flex', gap: '1rem', justifyContent: 'flex-end', marginTop: '1rem' }}>
                    <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
                    <button type="submit" disabled={submitting || !data.name} className="btn-primary" style={{ minWidth: '100px' }}>{submitting ? 'Saving...' : 'Save Changes'}</button>
                </div>
            </form>
        </motion.div>
    </div>
  );
};

export const CoverImageModal: React.FC<{ isOpen: boolean; onClose: () => void; imagePath: string }> = ({ isOpen, onClose, imagePath }) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, isOpen, onClose);
  if (!isOpen) return null;
  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Cover image" tabIndex={-1} style={{ outline: 'none', position: 'fixed', inset: 0, zIndex: 1100, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--overlay-backdrop)', backdropFilter: 'blur(4px)' }} onClick={onClose}>
        <img src={imagePath} alt="Cover" style={{ maxWidth: '90vw', maxHeight: '90vh', objectFit: 'contain', borderRadius: '8px', boxShadow: 'var(--shadow-xl)' }} onClick={e => e.stopPropagation()} />
    </div>
  );
};
