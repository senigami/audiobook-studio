import React, { useRef } from 'react';
import { motion } from 'framer-motion';
import { Trash2, Upload } from 'lucide-react';
import { emitToast } from '@/utils/toast';
import { api } from '@/api';
import { CHAPTER_IMPORT_ACCEPT, CHAPTER_IMPORT_TYPES_LABEL, getChapterImportError, isPlainTextChapterImportFile, isSupportedChapterImportFile } from '@/pages/Book/lib/chapterImport';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useDragDropHighlight } from '@/hooks/useDragDropHighlight';

interface StagedFile {
  id: number;
  file: File;
  supported: boolean;
  /** null while the file is still being read. */
  words: number | null;
  /** The browser could not read the file; it is skipped like a wrong type. */
  unreadable?: boolean;
}

const fileKey = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;

let stagedId = 0;

function countWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

/** Word count for a staged file: .txt is counted here, .docx and .md are read by the server the way import reads them. */
async function countFileWords(file: File): Promise<number> {
  if (!isPlainTextChapterImportFile(file)) return api.previewManuscriptImport(file);
  return countWords(await readFileText(file));
}

function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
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
   * Resolves to the files that failed to import: those rows stay in the sheet,
   * the rest are cleared, so a retry never adds a chapter twice.
   */
  onImportFiles?: (files: File[]) => void | File[] | Promise<void | File[]>;
  submitting: boolean;
}

export const AddChapterModal: React.FC<AddChapterModalProps> = ({ isOpen, onClose, onSubmit, onStartBlank, onImportFiles, submitting }) => {
  const [title, setTitle] = React.useState('');
  const [text, setText] = React.useState('');
  const [file, setFile] = React.useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [staged, setStaged] = React.useState<StagedFile[]>([]);
  const [importBusy, setImportBusy] = React.useState(false);
  useFocusTrap(dialogRef, isOpen, onClose);
  React.useEffect(() => { if (!isOpen) { setStaged([]); setImportBusy(false); } }, [isOpen]);

  const stageFiles = (incoming: FileList | File[] | null | undefined) => {
    const list = incoming ? Array.from(incoming) : [];
    if (list.length === 0) return;
    if (!onImportFiles) {
      const first = list.find(isSupportedChapterImportFile);
      if (first) handleFileChange(first);
      else emitToast(getChapterImportError(list[0]));
      return;
    }
    // The same file dropped twice (or browsed after a drop) gets one row, not two chapters.
    const seen = new Set(staged.map((r) => fileKey(r.file)));
    const rows: StagedFile[] = [];
    for (const f of list) {
      const key = fileKey(f);
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({ id: ++stagedId, file: f, supported: isSupportedChapterImportFile(f), words: null });
    }
    if (rows.length === 0) return;
    setStaged((prev) => [...prev, ...rows]);
    rows.filter((r) => r.supported).forEach((r) => {
      countFileWords(r.file).then(
        (words) => setStaged((prev) => prev.map((x) => (x.id === r.id ? { ...x, words } : x))),
        () => setStaged((prev) => prev.map((x) => (x.id === r.id ? { ...x, words: 0, unreadable: true } : x))),
      );
    });
  };

  const importStaged = async (files: File[]) => {
    if (!onImportFiles) return;
    setImportBusy(true);
    try {
      const failed = await onImportFiles(files);
      if (Array.isArray(failed)) {
        setStaged((prev) => prev.filter((r) => failed.includes(r.file)));
      }
    } finally {
      setImportBusy(false);
    }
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
  const readyFiles = staged.filter((r) => r.supported && !r.unreadable && r.words !== null);
  const reading = staged.some((r) => r.supported && r.words === null);
  const importing = staged.length > 0;
  const submitDisabled = submitting || importBusy || (importing ? reading || readyFiles.length === 0 : !trimmedTitle);
  const submitLabel = submitting || importBusy ? 'Saving...' : importing ? `Add ${readyFiles.length} ${readyFiles.length === 1 ? 'chapter' : 'chapters'}` : 'Add Chapter';

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--overlay-backdrop)', backdropFilter: 'blur(4px)' }}>
        <motion.div ref={dialogRef} role="dialog" aria-modal="true" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="glass-panel" style={{ width: '100%', maxWidth: '600px', padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1.5rem', border: '1px solid var(--border)' }}>
            <h3 style={{ fontSize: '1.25rem', fontWeight: 600 }}>{onImportFiles ? 'Add chapters' : 'Add New Chapter'}</h3>
            <form onSubmit={(e) => { e.preventDefault(); if (importing) { if (!submitDisabled) void importStaged(readyFiles.map((r) => r.file)); return; } if (!trimmedTitle) return; onSubmit(trimmedTitle, text, file); }} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                {!importing && (<div>
                    <label style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: '0.5rem', display: 'block' }}>Chapter Title *</label>
                    <input autoFocus required value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Chapter 1" style={{ background: 'var(--surface-light)', border: '1px solid var(--border)', color: 'var(--text-primary)', padding: '0.75rem', borderRadius: '8px', width: '100%', outline: 'none' }} />
                </div>)}
                {onImportFiles && (
                  <div>
                    <input type="file" ref={fileInputRef} multiple aria-label="Choose manuscript files" onChange={e => { stageFiles(e.target.files); e.target.value = ''; }} accept={CHAPTER_IMPORT_ACCEPT} style={{ display: 'none' }} />
                    <div
                      {...dragDropProps}
                      role="group"
                      aria-label="Drop manuscript files"
                      data-testid="chapter-drop-zone"
                      style={{ border: `2px ${isDragging ? 'solid' : 'dashed'} ${isDragging ? 'var(--action-primary)' : 'color-mix(in srgb, var(--action-primary) 55%, transparent)'}`, background: isDragging ? 'var(--accent-tint-bg)' : 'var(--accent-glow)', borderRadius: '12px', padding: '1.25rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.875rem' }}
                    >
                      <Upload size={18} aria-hidden="true" />
                      <div><strong>{isDragging ? 'Release to add' : 'Drop files here'}</strong></div>
                      <div>{CHAPTER_IMPORT_TYPES_LABEL}, several at once</div>
                      <button type="button" className="btn-ghost" onClick={() => fileInputRef.current?.click()}>or browse</button>
                    </div>
                    {staged.length > 0 && (
                      <ul aria-label="Files to add" style={{ listStyle: 'none', margin: '0.75rem 0 0', padding: 0, maxHeight: '200px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: '12px', background: 'var(--surface)' }}>
                        {staged.map((r, i) => (
                          <li key={r.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', padding: '0.625rem 0.875rem', borderTop: i > 0 ? '1px solid var(--border)' : undefined }}>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.file.name}</div>
                              <div style={{ fontSize: 'var(--type-micro)', color: 'var(--text-muted)' }}>
                                {!r.supported ? `Use ${CHAPTER_IMPORT_TYPES_LABEL}` : r.unreadable ? "Couldn't read this file" : r.words === null ? 'Reading...' : `${r.words.toLocaleString()} ${r.words === 1 ? 'word' : 'words'}`}
                              </div>
                            </div>
                            <span style={{ ...capsuleBase, ...(!r.supported || r.unreadable ? capsuleStyles.unsupported : r.words === null ? capsuleStyles.reading : capsuleStyles.ready) }}>
                              {!r.supported ? 'Not supported' : r.unreadable ? 'Skipped' : r.words === null ? 'Reading...' : 'Ready'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {!onImportFiles && <div>
                    <label style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: '0.5rem', display: 'block' }}>Upload Manuscript (Optional)</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                        <input type="file" ref={fileInputRef} onChange={e => handleFileChange(e.target.files?.[0] || null)} accept={CHAPTER_IMPORT_ACCEPT} style={{ display: 'none' }} />
                        <button type="button" onClick={() => fileInputRef.current?.click()} className="btn-ghost" style={{ border: '1px dashed var(--border)', padding: '0.75rem 1.5rem' }}>{file ? file.name : 'Choose a .docx, .txt or .md file...'}</button>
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
