import React, { useRef } from 'react';
import { motion } from 'framer-motion';
import { Trash2, Upload } from 'lucide-react';
import { emitToast } from '@/utils/toast';
import { getChapterImportError, isSupportedChapterImportFile } from '@/pages/Book/lib/chapterImport';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useDragDropHighlight } from '@/hooks/useDragDropHighlight';

interface StagedFile {
  id: number;
  file: File;
  supported: boolean;
  /** null while the file is still being read. */
  words: number | null;
}

let stagedId = 0;

function countWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

function readFileText(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => resolve('');
    reader.readAsText(file);
  });
}

const capsuleBase: React.CSSProperties = { fontSize: 'var(--type-micro)', fontWeight: 600, padding: '2px 10px', borderRadius: '999px', whiteSpace: 'nowrap' };
const capsuleStyles = {
  ready: { background: 'var(--success-tint-bg)', color: 'var(--success-on-tint)' },
  reading: { background: 'var(--surface-alt)', color: 'var(--text-muted)' },
  unsupported: { background: 'var(--error-tint-bg)', color: 'var(--error-text)' },
} as const;

interface AddChapterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (title: string, text: string, file: File | null) => void;
  /** Create an empty chapter and open it in Write. */
  onStartBlank?: (title: string) => void;
  /**
   * Add several manuscript files as chapters (one chapter per file, titled from
   * the file name). When given, dropped or browsed files are listed in the sheet
   * and added together; when absent, only the first valid file is used.
   */
  onImportFiles?: (files: File[]) => void | Promise<void>;
  submitting: boolean;
}

export const AddChapterModal: React.FC<AddChapterModalProps> = ({ isOpen, onClose, onSubmit, onStartBlank, onImportFiles, submitting }) => {
  const [title, setTitle] = React.useState('');
  const [text, setText] = React.useState('');
  const [file, setFile] = React.useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [staged, setStaged] = React.useState<StagedFile[]>([]);
  useFocusTrap(dialogRef, isOpen);
  React.useEffect(() => { if (!isOpen) setStaged([]); }, [isOpen]);

  const stageFiles = (incoming: FileList | File[] | null | undefined) => {
    const list = incoming ? Array.from(incoming) : [];
    if (list.length === 0) return;
    if (!onImportFiles) {
      const first = list.find(isSupportedChapterImportFile);
      if (first) handleFileChange(first);
      else emitToast(getChapterImportError(list[0]));
      return;
    }
    const rows: StagedFile[] = list.map((f) => {
      const supported = isSupportedChapterImportFile(f);
      return { id: ++stagedId, file: f, supported, words: null };
    });
    setStaged((prev) => [...prev, ...rows]);
    rows.filter((r) => r.supported).forEach((r) => {
      const read = readFileText(r.file);
      void read.catch(() => '').then((t) => {
        setStaged((prev) => prev.map((x) => (x.id === r.id ? { ...x, words: countWords(t) } : x)));
      });
    });
  };
  const { isDragging, dragDropProps } = useDragDropHighlight(stageFiles);

  const handleFileChange = (nextFile: File | null) => {
    if (!nextFile) {
      setFile(null);
      return;
    }
    if (!isSupportedChapterImportFile(nextFile)) {
      emitToast(getChapterImportError(nextFile));
      if (fileInputRef.current) fileInputRef.current.value = '';
      setFile(null);
      return;
    }
    setFile(nextFile);
  };

  if (!isOpen) return null;

  const trimmedTitle = title.trim();
  const readyFiles = staged.filter((r) => r.supported && r.words !== null);
  const reading = staged.some((r) => r.supported && r.words === null);
  const importing = staged.length > 0;
  const submitDisabled = submitting || (importing ? reading || readyFiles.length === 0 : !trimmedTitle);
  const submitLabel = submitting ? 'Saving...' : importing ? `Add ${readyFiles.length} ${readyFiles.length === 1 ? 'chapter' : 'chapters'}` : 'Add Chapter';

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--overlay-backdrop)', backdropFilter: 'blur(4px)' }}>
        <motion.div ref={dialogRef} role="dialog" aria-modal="true" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="glass-panel" style={{ width: '100%', maxWidth: '600px', padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1.5rem', border: '1px solid var(--border)' }}>
            <h3 style={{ fontSize: '1.25rem', fontWeight: 600 }}>Add New Chapter</h3>
            <form onSubmit={(e) => { e.preventDefault(); if (importing) { if (!submitDisabled) void onImportFiles?.(readyFiles.map((r) => r.file)); return; } if (!trimmedTitle) return; onSubmit(trimmedTitle, text, file); }} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                {!importing && (<div>
                    <label style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: '0.5rem', display: 'block' }}>Chapter Title *</label>
                    <input autoFocus required value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Chapter 1" style={{ background: 'var(--surface-light)', border: '1px solid var(--border)', color: 'var(--text-primary)', padding: '0.75rem', borderRadius: '8px', width: '100%', outline: 'none' }} />
                </div>)}
                {onImportFiles && (
                  <div>
                    <input type="file" ref={fileInputRef} multiple aria-label="Choose manuscript files" onChange={e => { stageFiles(e.target.files); e.target.value = ''; }} accept=".txt" style={{ display: 'none' }} />
                    <div
                      {...dragDropProps}
                      data-testid="chapter-drop-zone"
                      style={{ border: `2px dashed ${isDragging ? 'var(--action-primary)' : 'var(--border)'}`, background: isDragging ? 'var(--accent-glow)' : 'transparent', borderRadius: '12px', padding: '1.25rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.875rem' }}
                    >
                      <Upload size={18} aria-hidden="true" />
                      <div><strong>{isDragging ? 'Release to add' : 'Drop files here'}</strong></div>
                      <div>.txt, several at once</div>
                      <button type="button" className="btn-ghost" onClick={() => fileInputRef.current?.click()}>or browse</button>
                    </div>
                    {staged.length > 0 && (
                      <ul aria-label="Files to add" style={{ listStyle: 'none', margin: '0.75rem 0 0', padding: 0, maxHeight: '200px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                        {staged.map((r) => (
                          <li key={r.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', padding: '0.5rem 0.75rem', border: '1px solid var(--border)', borderRadius: '10px' }}>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.file.name}</div>
                              <div style={{ fontSize: 'var(--type-micro)', color: 'var(--text-muted)' }}>
                                {!r.supported ? 'Use .txt' : r.words === null ? 'Reading...' : `${r.words.toLocaleString()} ${r.words === 1 ? 'word' : 'words'}`}
                              </div>
                            </div>
                            <span style={{ ...capsuleBase, ...(!r.supported ? capsuleStyles.unsupported : r.words === null ? capsuleStyles.reading : capsuleStyles.ready) }}>
                              {!r.supported ? 'Not supported' : r.words === null ? 'Reading...' : 'Ready'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {!importing && <div>
                    <label style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: '0.5rem', display: 'block' }}>Upload Manuscript (Optional)</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                        {!onImportFiles && <input type="file" ref={fileInputRef} onChange={e => handleFileChange(e.target.files?.[0] || null)} accept=".txt" style={{ display: 'none' }} />}
                        <button type="button" onClick={() => fileInputRef.current?.click()} className="btn-ghost" style={{ border: '1px dashed var(--border)', padding: '0.75rem 1.5rem' }}>{file ? file.name : 'Choose .txt File...'}</button>
                        {file && <button type="button" onClick={() => setFile(null)} className="btn-danger" style={{ padding: '0.5rem' }}><Trash2 size={16} /></button>}
                    </div>
                </div>}
                {!file && !importing && (
                    <div>
                        <label style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: '0.5rem', display: 'block' }}>Or Paste Text</label>
                        <textarea value={text} onChange={e => setText(e.target.value)} placeholder="Paste your chapter text here..." rows={6} style={{ background: 'var(--surface-light)', border: '1px solid var(--border)', color: 'var(--text-primary)', padding: '0.75rem', borderRadius: '8px', width: '100%', outline: 'none', resize: 'vertical', fontFamily: 'monospace' }} />
                    </div>
                )}
                <div style={{ display: 'flex', gap: '1rem', justifyContent: 'flex-end', marginTop: '1rem' }}>
                    <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
                    {onStartBlank && !importing && (
                      <button type="button" disabled={submitting || !trimmedTitle} onClick={() => onStartBlank(trimmedTitle)} className="btn-ghost" title="Create an empty chapter and start writing">Start blank</button>
                    )}
                    <button type="submit" disabled={submitDisabled} className="btn-primary" style={{ minWidth: '100px' }}>{submitLabel}</button>
                </div>
            </form>
        </motion.div>
    </div>
  );
};
