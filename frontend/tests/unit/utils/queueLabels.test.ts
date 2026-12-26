import { describe, it, expect } from 'vitest';
import { formatQueueContext } from '@/utils/queueLabels';

describe('formatQueueContext', () => {
  it('uses project name when present', () => {
    expect(formatQueueContext({
      id: 'job-1',
      project_id: 'project-1',
      chapter_id: 'chapter-1',
      split_part: 0,
      status: 'queued',
      created_at: 0,
      completed_at: null,
      project_name: 'Project A',
      engine: 'xtts',
    })).toBe('Project A');
  });

  it('labels an empty-engine row without a project as plain "Synthesis", never "Unavailable"', () => {
    const base = { id: 'job-6', project_id: '', chapter_id: '', split_part: 0, status: 'failed', created_at: 0, completed_at: null } as any;
    expect(formatQueueContext({ ...base, engine: '' })).toBe('Synthesis');
    expect(formatQueueContext({ ...base, engine: undefined })).toBe('Synthesis');
    expect(formatQueueContext({ ...base, engine: 'voice_test', kind: 'voice_test' })).toBe('Voice Preview');
    expect(formatQueueContext({ ...base, engine: 'xtts' })).toBe('XTTS Synthesis');
  });

  // #337: labels follow the job kind; engine only names the engine.
  it('labels a row by its kind, not by a kind value hidden in engine', () => {
    const base = { id: 'job-7', project_id: '', chapter_id: '', split_part: 0, status: 'done', created_at: 0, completed_at: null } as any;
    expect(formatQueueContext({ ...base, kind: 'assembly', engine: 'audiobook' })).toBe('Audiobook Assembly');
    expect(formatQueueContext({ ...base, kind: 'voice_build', engine: null })).toBe('Voice Build');
    // A gateway job keeps its real engine id and reads as that engine's synthesis.
    expect(formatQueueContext({ ...base, kind: 'api_synthesis', engine: 'xtts' })).toBe('XTTS Synthesis');
  });
});
