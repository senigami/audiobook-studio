import React from 'react';
import { AlertTriangle, CheckCircle } from 'lucide-react';
import type { Job, Project } from '@/types';

interface AssemblyProgressProps {
  project: Project;
  activeAssemblyJob?: Job;
  finishedAssemblyJob?: Job;
}

export const AssemblyProgress: React.FC<AssemblyProgressProps> = ({
  project,
  activeAssemblyJob,
  finishedAssemblyJob
}) => {
  if (activeAssemblyJob) {
    return (
      <div style={{ background: 'var(--accent-glow)', border: '1px solid var(--action-primary)', borderRadius: '12px', padding: '1.5rem', boxShadow: 'var(--shadow-sm)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
              <h2 style={{ fontSize: '1.17em', fontWeight: 600, color: 'var(--text-primary)' }}>Assembling {project.name}...</h2>
              <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                  {Math.round(activeAssemblyJob.progress * 100)}%
              </div>
          </div>
          <div style={{ width: '100%', height: '8px', background: 'var(--progress-track)', borderRadius: '4px', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${activeAssemblyJob.progress * 100}%`, background: 'var(--action-primary)', transition: 'width 0.3s' }} />
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>
              ETA: {activeAssemblyJob.eta_seconds ? `${Math.floor(activeAssemblyJob.eta_seconds / 60)}m ${activeAssemblyJob.eta_seconds % 60}s` : 'Calculating...'}
          </div>
      </div>
    );
  }

  if (finishedAssemblyJob?.status === 'failed' || finishedAssemblyJob?.status === 'error') {
    return (
      <div role="alert" style={{ background: 'var(--surface)', color: 'var(--error-text)', borderRadius: '12px', padding: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem', border: '1px solid var(--error)' }}>
          <AlertTriangle size={20} aria-hidden="true" />
          <span style={{ fontWeight: 600 }}>Couldn’t assemble the book. Open Queue to see why.</span>
      </div>
    );
  }

  if (finishedAssemblyJob?.status === 'done') {
    return (
      <div style={{ background: 'var(--surface)', color: 'var(--success-text)', borderRadius: '12px', padding: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem', border: '1px solid var(--success)' }}>
          <CheckCircle size={20} />
          <span style={{ fontWeight: 600 }}>Audiobook assembled successfully! {finishedAssemblyJob.output_mp3}</span>
      </div>
    );
  }

  return null;
};
