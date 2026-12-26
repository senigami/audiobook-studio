import React from 'react';
import { Download, Trash2, Image as ImageIcon, CheckCircle, Book } from 'lucide-react';
import { InlineEdit } from '@/components/forms/InlineEdit';
import { usePendingDeletes } from '@/hooks/usePendingDeletes';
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
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem' }}>
        <h3 style={{ fontSize: 'var(--type-headline)', fontWeight: 600 }}>Project Assemblies</h3>
        <button ref={assembleButtonRef} type="button" onClick={onStartAssembly} className="btn-ghost" style={{ fontSize: 'var(--type-callout)', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Book size={16} aria-hidden="true" /> Assemble Project
        </button>
      </div>

      {visibleAudiobooks.length > 0 ? (
        <div style={{ background: 'var(--surface)', borderRadius: '12px', border: '1px solid var(--border)', overflow: 'hidden', boxShadow: 'var(--shadow-sm)' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead>
              <tr style={{ background: 'var(--surface-light)', borderBottom: '1px solid var(--border)' }}>
                <th style={{ padding: '1rem', fontSize: 'var(--type-caption)', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Assembly</th>
                <th style={{ padding: '1rem', fontSize: 'var(--type-caption)', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Created</th>
                <th style={{ padding: '1rem', fontSize: 'var(--type-caption)', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Stats</th>
                <th style={{ padding: '1rem', fontSize: 'var(--type-caption)', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleAudiobooks.map((a, i) => (
                <tr key={a.filename} className="hover-bg-subtle" style={{ borderBottom: i === visibleAudiobooks.length - 1 ? 'none' : '1px solid var(--border)', transition: 'background 0.2s' }}>
                  <td style={{ padding: '1rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                        <div style={{
                            width: '40px',
                            aspectRatio: '2/3',
                            borderRadius: '4px',
                            overflow: 'hidden',
                            background: 'var(--surface-light)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                            border: '1px solid var(--border)',
                            boxShadow: 'var(--shadow-sm)'
                        }}>
                            {a.cover_url ? (
                                <img src={a.cover_url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" />
                            ) : (
                                <ImageIcon size={20} style={{ opacity: 0.3 }} />
                            )}
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
                            <span style={{ fontSize: 'var(--type-callout)', fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {a.title || a.filename}
                            </span>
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
                            <span style={{ fontSize: 'var(--type-micro)', color: 'var(--text-muted)', fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: '1px' }}>
                                {a.filename}
                            </span>
                        </div>
                    </div>
                  </td>
                  <td style={{ padding: '1rem', fontSize: 'var(--type-callout)', color: 'var(--text-primary)' }}>
                    {formatRelativeTime(a.created_at)}
                  </td>
                  <td style={{ padding: '1rem', fontSize: 'var(--type-callout)', color: 'var(--text-secondary)' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        {a.duration_seconds && <span>{formatLength(a.duration_seconds)}</span>}
                        {a.size_bytes && <span style={{ fontSize: 'var(--type-caption)', opacity: 0.8 }}>{formatFileSize(a.size_bytes)}</span>}
                    </div>
                  </td>
                  <td style={{ padding: '1rem', textAlign: 'right' }}>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                        <button
                            onClick={() => {
                                if (!a.url) {
                                    return;
                                }
                                const link = document.createElement('a');
                                link.href = a.url;
                                link.download = a.download_filename || a.filename;
                                link.click();
                            }}
                            className="btn-ghost"
                            style={{ padding: '0.5rem', color: 'var(--action-primary)' }}
                            title="Download"
                            aria-label={`Download ${a.title || a.filename}`}
                        >
                            <Download size={18} aria-hidden="true" />
                        </button>
                        <button
                            onClick={() => handleDelete(a.filename)}
                            className="btn-ghost"
                            style={{ padding: '0.5rem', color: 'var(--text-error)' }}
                            title="Delete"
                            aria-label={`Delete ${a.title || a.filename}`}
                        >
                            <Trash2 size={18} aria-hidden="true" />
                        </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
                <h4 style={{ fontSize: 'var(--type-headline)', fontWeight: 600, color: 'var(--text-primary)' }}>No assemblies yet</h4>
                <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--type-callout)', maxWidth: '300px', margin: '0.5rem auto 0' }}>
                    Assemblies are created from the Chapters tab.
                </p>
            </div>
            <button onClick={onStartAssembly} className="btn-ghost" style={{ border: '1px solid var(--border)', marginTop: '0.5rem' }}>
                Go to Chapters to Assemble
            </button>
        </div>
      )}
    </div>
  );
};
