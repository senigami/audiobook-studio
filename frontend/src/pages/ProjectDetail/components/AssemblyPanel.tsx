import React from 'react';
import { Download, Trash2, Image as ImageIcon, CheckCircle, Book } from 'lucide-react';
import { InlineEdit } from '@/components/forms/InlineEdit';
import { usePendingDeletes } from '@/hooks/usePendingDeletes';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import '@/pages/ProjectDetail/components/AssemblyPanel.css';
import type { Audiobook } from '@/types';

interface AssemblyPanelProps {
  availableAudiobooks: Audiobook[];
  onStartAssembly: () => void;
  onDeleteAudiobook: (filename: string) => Promise<boolean>;
  onUpdateMetadata: (filename: string, description: string) => Promise<boolean>;
  formatLength: (seconds: number) => string;
  formatFileSize: (bytes?: number) => string;
  formatRelativeTime: (timestamp?: number) => string;
  /** Lets the page return focus here when the chapter picker closes (#610). */
  assembleButtonRef?: React.Ref<HTMLButtonElement>;
}

export const AssemblyPanel: React.FC<AssemblyPanelProps> = ({
  availableAudiobooks,
  onStartAssembly,
  onDeleteAudiobook,
  onUpdateMetadata,
  formatLength,
  formatFileSize,
  formatRelativeTime,
  assembleButtonRef,
}) => {
  // Assemblies waiting out their undo window are hidden from the list.
  const { hiddenIds: hiddenAudiobooks, schedule: scheduleDelete } = usePendingDeletes();
  const handleDelete = (filename: string) => {
    scheduleDelete(filename, {
      message: `Deleted ${filename}`,
      failureMessage: `Couldn't delete ${filename}`,
      run: async () => {
        if (!(await onDeleteAudiobook(filename))) throw new Error('Audiobook delete failed');
      },
    });
  };
  const [localAudiobooks, setLocalAudiobooks] = React.useState(availableAudiobooks);

  React.useEffect(() => {
    setLocalAudiobooks(availableAudiobooks);
  }, [availableAudiobooks]);

  const visibleAudiobooks = localAudiobooks.filter(a => !hiddenAudiobooks.has(a.filename));

  const handleUpdateDescription = async (filename: string, newValue: string) => {
    const success = await onUpdateMetadata(filename, newValue);
    if (success) {
        setLocalAudiobooks(prev => prev.map(a => a.filename === filename ? { ...a, description: newValue } : a));
    }
  };
  const isPhone = useMediaQuery('(max-width: 768px)');

  const download = (a: Audiobook) => {
    if (!a.url) return;
    const link = document.createElement('a');
    link.href = a.url;
    link.download = a.download_filename || a.filename;
    link.click();
  };
  const cover = (a: Audiobook) => (
    <div className="assembly-item__cover">
      {a.cover_url ? <img src={a.cover_url} alt="" /> : <ImageIcon size={20} aria-hidden="true" />}
    </div>
  );
  const titleAndDescription = (a: Audiobook) => (
    <>
      <span className="assembly-item__title">{a.title || a.filename}</span>
      <InlineEdit
        value={a.description || ''}
        onSave={(val) => handleUpdateDescription(a.filename, val)}
        placeholder="Add description..."
        style={{
          fontSize: 'var(--type-caption)',
          color: a.description ? 'var(--text-primary)' : 'var(--text-muted)',
          marginTop: '2px',
          minHeight: '1.1rem'
        }}
      />
    </>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem' }}>
        <h2 style={{ fontSize: 'var(--type-headline)', fontWeight: 600 }}>Project Assemblies</h2>
        <button ref={assembleButtonRef} type="button" onClick={onStartAssembly} className="btn-ghost" style={{ fontSize: 'var(--type-callout)', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Book size={16} aria-hidden="true" /> Assemble Project
        </button>
      </div>

      {visibleAudiobooks.length > 0 ? (
        // A table's columns do not fit a phone, and restyling one into blocks loses
        // its meaning to a screen reader, so the narrow layout is a list.
        isPhone ? (
          <ul className="assembly-list" aria-label="Assemblies">
            {visibleAudiobooks.map((a) => (
              <li key={a.filename} className="assembly-card">
                <div className="assembly-item">
                  {cover(a)}
                  <div className="assembly-item__text">
                    {titleAndDescription(a)}
                    <span className="assembly-item__stats">
                      {[
                        a.duration_seconds ? formatLength(a.duration_seconds) : null,
                        a.size_bytes ? formatFileSize(a.size_bytes) : null,
                        formatRelativeTime(a.created_at),
                      ].filter(Boolean).join(' · ')}
                    </span>
                    <span className="assembly-item__file">{a.filename}</span>
                  </div>
                </div>
                <div className="assembly-card__actions">
                  <button type="button" onClick={() => download(a)} className="btn-ghost assembly-action assembly-action--download" aria-label={`Download ${a.title || a.filename}`}>
                    <Download size={18} aria-hidden="true" /> Download
                  </button>
                  <button type="button" onClick={() => handleDelete(a.filename)} className="btn-ghost assembly-action assembly-action--delete" aria-label={`Delete ${a.title || a.filename}`}>
                    <Trash2 size={18} aria-hidden="true" /> Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="assembly-table">
            <table>
              <thead>
                <tr>
                  <th>Assembly</th>
                  <th>Created</th>
                  <th>Stats</th>
                  <th className="assembly-table__end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleAudiobooks.map((a) => (
                  <tr key={a.filename} className="hover-bg-subtle">
                    <td>
                      <div className="assembly-item">
                        {cover(a)}
                        <div className="assembly-item__text">
                          {titleAndDescription(a)}
                          <span className="assembly-item__file">{a.filename}</span>
                        </div>
                      </div>
                    </td>
                    <td>{formatRelativeTime(a.created_at)}</td>
                    <td className="assembly-table__stats">
                      <div>
                        {a.duration_seconds && <span>{formatLength(a.duration_seconds)}</span>}
                        {a.size_bytes && <span>{formatFileSize(a.size_bytes)}</span>}
                      </div>
                    </td>
                    <td className="assembly-table__end">
                      <div>
                        <button type="button" onClick={() => download(a)} className="btn-ghost assembly-action assembly-action--download" title="Download" aria-label={`Download ${a.title || a.filename}`}>
                          <Download size={18} aria-hidden="true" />
                        </button>
                        <button type="button" onClick={() => handleDelete(a.filename)} className="btn-ghost assembly-action assembly-action--delete" title="Delete" aria-label={`Delete ${a.title || a.filename}`}>
                          <Trash2 size={18} aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <div style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '4rem 2rem',
            background: 'var(--surface)',
            borderRadius: '12px',
            border: '1px dashed var(--border)',
            textAlign: 'center',
            gap: '1rem'
        }}>
            <div style={{ background: 'var(--surface-light)', padding: '1rem', borderRadius: '50%', color: 'var(--text-muted)' }}>
                <CheckCircle size={32} />
            </div>
            <div>
                <h3 style={{ fontSize: 'var(--type-headline)', fontWeight: 600, color: 'var(--text-primary)' }}>No assemblies yet</h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--type-callout)', maxWidth: '300px', margin: '0.5rem auto 0' }}>
                    Assemblies are made here, from your rendered chapters.
                </p>
            </div>
            <button onClick={onStartAssembly} className="btn-ghost" style={{ border: '1px solid var(--border)', marginTop: '0.5rem' }}>
                Assemble Project
            </button>
        </div>
      )}
    </div>
  );
};
