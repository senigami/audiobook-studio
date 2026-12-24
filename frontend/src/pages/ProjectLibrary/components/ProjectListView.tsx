import React from 'react';
import { Trash2, ExternalLink, Calendar, User, BookOpen } from 'lucide-react';
import type { Project } from '@/types';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { BookStatusCapsule } from './BookStatusCapsule';
import './ProjectListView.css';

interface ProjectListViewProps {
    projects: Project[];
    onSelect: (projectId: string) => void;
    onOpenDetails: (projectId: string) => void;
    onDelete: (id: string, name: string) => void;
    formatDate: (timestamp: number) => string;
}

const columnHeaderStyle: React.CSSProperties = {
    padding: '1rem 1.5rem',
    fontSize: 'var(--type-caption)',
    fontWeight: 600,
    color: 'var(--text-muted)',
    textTransform: 'uppercase',
    letterSpacing: '0.05em'
};

export const ProjectListView: React.FC<ProjectListViewProps> = ({
    projects,
    onSelect,
    onOpenDetails,
    onDelete,
    formatDate
}) => {
    return (
        <div
            role="list"
            className="project-list-view"
            style={{
                background: 'var(--surface)',
                borderRadius: '16px',
                border: '1px solid var(--border)',
                overflow: 'hidden'
            }}
        >
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead>
                    <tr style={{ background: 'var(--bg-alt)', borderBottom: '1px solid var(--border)' }}>
                        <th style={columnHeaderStyle}>Book</th>
                        <th style={columnHeaderStyle}>Status</th>
                        <th style={columnHeaderStyle}>Series</th>
                        <th style={columnHeaderStyle}>Created</th>
                        <th style={columnHeaderStyle}>Updated</th>
                        <th style={{ ...columnHeaderStyle, textAlign: 'right' }}>Actions</th>
                    </tr>
                </thead>
                <tbody>
                    {projects.map((project, index) => (
                        <tr
                            key={project.id}
                            data-testid={`project-row-${project.id}`}
                            style={{
                                borderBottom: index === projects.length - 1 ? 'none' : '1px solid var(--border)',
                                transition: 'background 0.2s ease',
                                cursor: 'pointer'
                            }}
                            className="list-row-hover"
                            onClick={() => onSelect(project.id)}
                        >
                            <td className="list-cell-project" style={{ padding: '1rem 1.5rem' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                                    <div style={{
                                        width: '40px',
                                        height: '54px',
                                        borderRadius: '4px',
                                        overflow: 'hidden',
                                        background: 'var(--bg-alt)',
                                        flexShrink: 0,
                                        border: '1px solid var(--border)'
                                    }}>
                                        {project.cover_image_path ? (
                                            <img
                                                src={project.cover_image_path}
                                                alt={project.name}
                                                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                            />
                                        ) : (
                                            <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
                                                <BookOpen size={20} />
                                            </div>
                                        )}
                                    </div>
                                    <div style={{ minWidth: 0, flex: 1 }}>
                                        <div className="list-cell-title-row">
                                            <h3 style={{ fontSize: 'var(--type-body)', fontWeight: 600, margin: 0, color: 'var(--text-primary)' }}>{project.name}</h3>
                                            <span className="list-cell-status-mobile">
                                                <BookStatusCapsule project={project} />
                                            </span>
                                        </div>
                                        {project.author && (
                                            <div className="list-cell-meta" style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                                                <User size={12} color="var(--text-muted)" />
                                                <span style={{ fontSize: 'var(--type-caption)', color: 'var(--text-muted)' }}>{project.author}</span>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </td>
                            <td className="list-cell-status-desktop" style={{ padding: '1rem 1.5rem' }}>
                                <BookStatusCapsule project={project} />
                            </td>
                            <td className="list-cell-series" style={{ padding: '1rem 1.5rem' }}>
                                <span style={{
                                    fontSize: 'var(--type-callout)',
                                    color: project.series ? 'var(--text-primary)' : 'var(--text-muted)',
                                    fontStyle: project.series ? 'normal' : 'italic'
                                }}>
                                    {project.series || 'No series'}
                                </span>
                            </td>
                            <td className="list-cell-created" style={{ padding: '1rem 1.5rem' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-muted)', fontSize: 'var(--type-callout)' }}>
                                    <Calendar size={14} />
                                    {formatDate(project.created_at)}
                                </div>
                            </td>
                            <td style={{ padding: '1rem 1.5rem' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-muted)', fontSize: 'var(--type-callout)' }}>
                                    <Calendar size={14} />
                                    {formatDate(project.updated_at)}
                                </div>
                            </td>
                            <td className="list-cell-actions" style={{ padding: '1rem 1.5rem', textAlign: 'right' }}>
                                <div style={{ display: 'flex', justifyContent: 'flex-end' }} onClick={e => e.stopPropagation()}>
                                    <ActionMenu
                                        entityLabel={project.name}
                                        onDelete={() => onDelete(project.id, project.name)}
                                        items={[
                                            { label: 'Book details', icon: BookOpen, onClick: () => onOpenDetails(project.id) },
                                            { label: 'Open', icon: ExternalLink, onClick: () => onSelect(project.id) },
                                            { label: 'Delete', icon: Trash2, onClick: () => onDelete(project.id, project.name), isDestructive: true }
                                        ]}
                                    />
                                </div>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
};
