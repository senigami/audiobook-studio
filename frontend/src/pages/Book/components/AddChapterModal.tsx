import React, { useRef } from 'react';
import { motion } from 'framer-motion';
import { Trash2, Upload, X } from 'lucide-react';
import { SegmentedControl } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/SegmentedControl';
import { emitToast } from '@/utils/toast';
import { api } from '@/api';
import { CHAPTER_IMPORT_ACCEPT, CHAPTER_IMPORT_TYPES_LABEL, CHAPTER_SHEET_IMPORT_ACCEPT, CHAPTER_SHEET_TYPES_LABEL, epubChapterFile, getChapterImportError, getChapterImportFileTitle, isEpubFile, isPlainTextChapterImportFile, isSupportedChapterImportFile } from '@/pages/Book/lib/chapterImport';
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
  /** Shown in place of the file name: a chapter read from an EPUB shows its title. */
  label?: string;
  /** Why the file was skipped, when the server said. */
  reason?: string;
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
  /** Prefilled, selected title (for example "Chapter 12"), so typing replaces it. */
  defaultTitle?: string;
}

type StartMode = 'blank' | 'upload' | 'paste';

const START_OPTIONS: { value: StartMode; label: string }[] = [
  { value: 'blank', label: 'Start blank' },
  { value: 'upload', label: 'Upload' },
  { value: 'paste', label: 'Paste' },
];

const fieldLabel: React.CSSProperties = { fontSize: 'var(--type-caption)', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.5rem', display: 'block' };

export const AddChapterModal: React.FC<AddChapterModalProps> = ({ isOpen, onClose, onSubmit, onStartBlank, onImportFiles, submitting, defaultTitle = '' }) => {
  const [title, setTitle] = React.useState(defaultTitle);
  const [mode, setMode] = React.useState<StartMode>('blank');
  const titleRef = useRef<HTMLInputElement>(null);
  // Read when the sheet opens. If the chapter list loads after that, the
  // suggestion follows it, but only while the field still holds the old one.
  const defaultTitleRef = useRef(defaultTitle);
  React.useEffect(() => {
    const previous = defaultTitleRef.current;
    defaultTitleRef.current = defaultTitle;
    setTitle((current) => (current === previous ? defaultTitle : current));
  }, [defaultTitle]);
  const [text, setText] = React.useState('');
  const [file, setFile] = React.useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [staged, setStaged] = React.useState<StagedFile[]>([]);
  const [importBusy, setImportBusy] = React.useState(false);
  useFocusTrap(dialogRef, isOpen, onClose);
  React.useEffect(() => {
    if (!isOpen) {
      setStaged([]);
      setImportBusy(false);
      setMode('blank');
      setText('');
      setFile(null);
      return;
    }
    // Each opening starts from the suggested title, selected so typing replaces it.
    setTitle(defaultTitleRef.current);
    requestAnimationFrame(() => titleRef.current?.select());
  }, [isOpen]);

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
      rows.push({ id: ++stagedId, file: f, supported: isSupportedChapterImportFile(f) || isEpubFile(f), words: null });
    }
    if (rows.length === 0) return;
    setStaged((prev) => [...prev, ...rows]);
    rows.filter((r) => r.supported && isEpubFile(r.file)).forEach((r) => {
      // The book's row gives way to one row per chapter, in the book's order.
      api.previewEpubImport(r.file).then(
        ({ chapters }) => setStaged((prev) => prev.flatMap((x) => (x.id !== r.id ? [x] : chapters.map((chapter, order) => {
          const chapterFile = epubChapterFile(chapter.title, chapter.text, order);
          return { id: ++stagedId, file: chapterFile, supported: true, words: chapter.word_count, label: getChapterImportFileTitle(chapterFile) };
        })))),
        (error: unknown) => setStaged((prev) => prev.map((x) => (x.id === r.id
          ? { ...x, words: 0, unreadable: true, reason: error instanceof Error && error.message ? error.message : undefined }
          : x))),
      );
    });
    rows.filter((r) => r.supported && !isEpubFile(r.file)).forEach((r) => {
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
  const importing = mode === 'upload' && staged.length > 0;
  // Dropped files are titled from their names, so the title field steps aside.
  const multiImport = mode === 'upload' && Boolean(onImportFiles);
  const needsContent = (mode === 'paste' && !text.trim()) || (mode === 'upload' && !file);
  const submitDisabled = submitting || importBusy || (multiImport ? reading || readyFiles.length === 0 : !trimmedTitle || needsContent);
  const submitLabel = submitting || importBusy ? 'Saving...' : importing ? `Add ${readyFiles.length} ${readyFiles.length === 1 ? 'chapter' : 'chapters'}` : 'Create';

  const submit = () => {
    if (submitDisabled) return;
    if (multiImport) {
      void importStaged(readyFiles.map((r) => r.file));
      return;
    }
    if (mode === 'blank') {
      if (onStartBlank) onStartBlank(trimmedTitle);
      else onSubmit(trimmedTitle, '', null);
      return;
    }
    if (mode === 'paste') {
      onSubmit(trimmedTitle, text, null);
      return;
    }
    onSubmit(trimmedTitle, '', file);
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 'var(--z-overlay)', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--overlay-backdrop)', backdropFilter: 'blur(4px)' }}>
        <motion.div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="add-chapter-title" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="glass-panel" style={{ width: '100%', maxWidth: '560px', padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem', border: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <h2 id="add-chapter-title" style={{ fontSize: 'var(--type-headline)', fontWeight: 600 }}>New chapter</h2>
                <button type="button" className="workspace-toolbar__icon-btn" onClick={onClose} aria-label="Close new chapter">
                    <X size={16} aria-hidden="true" />
                </button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); submit(); }} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {!multiImport && (<div>
                    <label htmlFor="add-chapter-title-input" style={fieldLabel}>Chapter title</label>
                    <input id="add-chapter-title-input" ref={titleRef} autoFocus required value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Chapter 1" aria-describedby={trimmedTitle ? undefined : 'add-chapter-title-hint'} style={{ background: 'var(--surface-light)', border: '1px solid var(--border)', color: 'var(--text-primary)', padding: '0.75rem', borderRadius: '8px', width: '100%', outline: 'none' }} />
                    {!trimmedTitle && <p id="add-chapter-title-hint" style={{ margin: '0.375rem 0 0', fontSize: 'var(--type-caption)', color: 'var(--text-muted)' }}>Give the chapter a title.</p>}
                </div>)}
                <SegmentedControl<StartMode> label="How to start" testId="chapter-start-mode" fill value={mode} onChange={setMode} options={START_OPTIONS} />
                {mode === 'blank' && (
                  <p style={{ margin: 0, fontSize: 'var(--type-callout)', color: 'var(--text-muted)' }}>Opens in Write so you can start typing.</p>
                )}
                {mode === 'upload' && onImportFiles && (
                  <div>
                    <input type="file" ref={fileInputRef} multiple aria-label="Choose manuscript files" onChange={e => { stageFiles(e.target.files); e.target.value = ''; }} accept={CHAPTER_SHEET_IMPORT_ACCEPT} style={{ display: 'none' }} />
                    <div
                      {...dragDropProps}
                      role="group"
                      aria-label="Drop manuscript files"
                      data-testid="chapter-drop-zone"
                      style={{ border: `2px ${isDragging ? 'solid' : 'dashed'} ${isDragging ? 'var(--action-primary)' : 'color-mix(in srgb, var(--action-primary) 55%, transparent)'}`, background: isDragging ? 'var(--accent-tint-bg)' : 'var(--accent-glow)', borderRadius: '12px', padding: '1.25rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: 'var(--type-callout)' }}
                    >
                      <Upload size={18} aria-hidden="true" />
                      <div><strong>{isDragging ? 'Release to add' : 'Drop files here'}</strong></div>
                      <div>{CHAPTER_SHEET_TYPES_LABEL}, several at once</div>
                      <button type="button" className="btn-ghost" onClick={() => fileInputRef.current?.click()}>or browse</button>
                    </div>
                    <p style={{ margin: '0.5rem 0 0', fontSize: 'var(--type-caption)', color: 'var(--text-muted)' }}>Each file becomes a chapter named after the file. An EPUB becomes one chapter for each entry in its contents list.</p>
                    {staged.length > 0 && (
                      <ul aria-label="Files to add" style={{ listStyle: 'none', margin: '0.75rem 0 0', padding: 0, maxHeight: '200px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: '12px', background: 'var(--surface)' }}>
                        {staged.map((r, i) => (
                          <li key={r.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', padding: '0.625rem 0.875rem', borderTop: i > 0 ? '1px solid var(--border)' : undefined }}>
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label ?? r.file.name}</div>
                              <div style={{ fontSize: 'var(--type-micro)', color: 'var(--text-muted)' }}>
                                {!r.supported ? `Use ${CHAPTER_SHEET_TYPES_LABEL}` : r.unreadable ? (r.reason ?? "Couldn't read this file") : r.words === null ? 'Reading...' : `${r.words.toLocaleString()} ${r.words === 1 ? 'word' : 'words'}`}
                              </div>
                            </div>
                            <span style={{ ...capsuleBase, ...(!r.supported || r.unreadable ? capsuleStyles.unsupported : r.words === null ? capsuleStyles.reading : capsuleStyles.ready) }}>
                              {!r.supported ? 'Not supported' : r.unreadable ? 'Skipped' : r.words === null ? 'Reading...' : 'Ready'}
                            </span>
                            <button type="button" className="workspace-toolbar__icon-btn" disabled={importBusy} onClick={() => setStaged((prev) => prev.filter((x) => x.id !== r.id))} aria-label={`Remove ${r.label ?? r.file.name}`}>
                              <X size={14} aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {mode === 'upload' && !onImportFiles && <div>
                    <label style={fieldLabel}>Manuscript file</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                        <input type="file" ref={fileInputRef} aria-label="Choose a manuscript file" onChange={e => handleFileChange(e.target.files?.[0] || null)} accept={CHAPTER_IMPORT_ACCEPT} style={{ display: 'none' }} />
                        <button type="button" onClick={() => fileInputRef.current?.click()} className="btn-ghost" style={{ border: '1px dashed var(--border)', padding: '0.75rem 1.5rem' }}>{file ? file.name : `Choose a ${CHAPTER_IMPORT_TYPES_LABEL} file...`}</button>
                        {file && <button type="button" onClick={() => setFile(null)} className="btn-danger" aria-label={`Remove ${file.name}`} style={{ padding: '0.5rem' }}><Trash2 size={16} aria-hidden="true" /></button>}
                    </div>
                </div>}
                {mode === 'paste' && (
                    <div>
                        <label htmlFor="add-chapter-paste" style={fieldLabel}>Chapter text</label>
                        <textarea id="add-chapter-paste" value={text} onChange={e => setText(e.target.value)} placeholder="Paste your chapter text here..." rows={6} style={{ background: 'var(--surface-light)', border: '1px solid var(--border)', color: 'var(--text-primary)', padding: '0.75rem', borderRadius: '8px', width: '100%', outline: 'none', resize: 'vertical', fontFamily: 'inherit' }} />
                    </div>
                )}
                <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', marginTop: '0.5rem' }}>
                    <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
                    <button type="submit" disabled={submitDisabled} className="btn-primary" style={{ minWidth: '100px' }}>{submitLabel}</button>
                </div>
            </form>
        </motion.div>
    </div>
  );
};
