import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { QueueItem } from '@/components/queue/QueueItem';
import { BACKEND_JOB_SHAPES } from '../../../helpers/jobKindShapes';

// #337: the queue row's progress source (whole job or the active segment)
// follows the job kind. These pin what the row shows for every engine/kind
// pair the backend sends, so reading `kind` instead of `engine` changes nothing.
vi.mock('@/components/progress/PredictiveProgressBar/PredictiveProgressBar', () => ({
  PredictiveProgressBar: ({ progress, label, dataTestId, persistenceKey, checkpointMode, onDisplayProgress }: any) => {
    React.useEffect(() => {
      onDisplayProgress?.(progress);
    }, [progress, onDisplayProgress]);
    return (
      <div
        data-testid={dataTestId || 'progress-bar'}
        data-progress={progress}
        data-persistence-key={persistenceKey}
        data-checkpoint-mode={checkpointMode}
      >
        {label}
      </div>
    );
  },
}));

const formatJobTitle = (j: any) => j.custom_title;

function renderRow(row: Record<string, unknown>, live: Record<string, unknown> | undefined) {
  render(
    <QueueItem
      job={{
        id: 'job-1',
        status: 'running',
        custom_title: 'Job One',
        project_name: null,
        split_part: 0,
        started_at: 1000,
        updated_at: 1000,
        progress: 0.2,
        ...row,
      } as any}
      liveJob={live ? ({
        id: 'job-1',
        status: 'running',
        progress: 0.2,
        started_at: 1000,
        updated_at: 1000,
        active_segment_id: 'seg-9',
        active_segment_progress: 0.7,
        ...live,
      } as any) : undefined}
      localPaused={false}
      formatJobTitle={formatJobTitle}
      formatTime={() => '10:00'}
      onRemove={vi.fn()}
    />,
  );
  return screen.getByTestId('queue-item-progress-bar');
}

const CONTEXT_LABEL: Record<string, string> = {
  synthesis: '',
  mixed: 'Mixed Engine Synthesis',
  voice_build: 'Voice Build',
  voice_test: 'Voice Preview',
  voice_ab_test: '',
  assembly: 'Audiobook Assembly',
  api_synthesis: '',
};

describe('QueueItem by job kind (#337)', () => {
  it.each(BACKEND_JOB_SHAPES)('$label shows the same progress source and labels', ({ engine, kind }) => {
    const bar = renderRow({ engine, kind }, { engine, kind });
    const isSegmentRow = kind === 'voice_build';

    expect(bar.getAttribute('data-progress')).toBe(isSegmentRow ? '0.7' : '0.2');
    expect(bar.getAttribute('data-persistence-key')).toBe(isSegmentRow ? 'job-1:seg-9' : 'job-1');
    expect(bar.getAttribute('data-checkpoint-mode')).toBe(isSegmentRow ? 'segment' : 'default');
    expect(bar.textContent).toBe('Processing...');
    expect(screen.getByRole('heading', { level: 4 }).textContent).toBe('Job One');
    if (CONTEXT_LABEL[kind]) expect(screen.getByText(CONTEXT_LABEL[kind])).toBeTruthy();
  });

  it('reads the kind from the live job when the queue row has none', () => {
    const bar = renderRow({ engine: 'voice_build' }, { engine: 'voice_build', kind: 'voice_build' });
    expect(bar.getAttribute('data-progress')).toBe('0.7');
  });

  it('decides on kind, not on an engine id', () => {
    const bar = renderRow({ engine: 'xtts', kind: 'voice_build' }, { engine: 'xtts', kind: 'voice_build' });
    expect(bar.getAttribute('data-progress')).toBe('0.7');
  });

  it('treats a row and live job without a kind as a plain render', () => {
    const bar = renderRow({ engine: 'voice_build' }, { engine: 'voice_build' });
    expect(bar.getAttribute('data-progress')).toBe('0.2');
  });
});
