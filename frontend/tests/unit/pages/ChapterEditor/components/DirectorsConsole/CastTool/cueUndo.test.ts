import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { cueData, stageDirectionData } from '@/pages/ChapterEditor/castBrush';
import { cuesUnder, restoreCues } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/cueUndo';
import type { ScriptAssignment, ScriptSpan } from '@/types';
import { cued, fakeServer } from './fakeChapter';

vi.mock('@/api', () => ({ api: { saveScriptAssignments: vi.fn(), fetchScriptView: vi.fn() } }));

type Change = 'voice' | 'clear' | 'addCue' | 'removeCue' | 'stageOn' | 'stageOff';
type Scope = 'line' | 'part';

/** A later change to line "a", or to its second word, as the server applies it. */
function later(server: ReturnType<typeof fakeServer>, change: Change, scope: Scope) {
  const apply = (fields: Omit<ScriptAssignment, 'span_ids'>) => {
    const span = server.spans().find((s: ScriptSpan) => s.text.includes('two'))!;
    const start = span.text.indexOf('two');
    server.apply(scope === 'line'
      ? { base_revision_id: null, assignments: server.spans().filter((s) => s.id !== 'b').map((s) => ({ span_ids: [s.id], ...fields })) }
      : { base_revision_id: null, assignments: [], range_assignments: [{ start_span_id: span.id, start_offset: start, end_span_id: span.id, end_offset: start + 3, ...fields }] });
  };
  const span = server.spans()[0];
  const keep = { character_id: span.character_id, speaker_profile_name: null };
  if (change === 'voice') apply({ character_id: 'ben', speaker_profile_name: null });
  if (change === 'clear') apply({ character_id: null, speaker_profile_name: null });
  if (change === 'addCue') apply({ ...keep, performance_data: cueData(span, { acting_note: 'new' }) });
  if (change === 'removeCue') apply({ ...keep, performance_data: null });
  if (change === 'stageOn' || change === 'stageOff') apply({ character_id: null, speaker_profile_name: null, performance_data: stageDirectionData() });
  if (change === 'stageOff') apply({ character_id: 'ben', speaker_profile_name: null, performance_data: null });
}

/** What Undo leaves on the word that was changed later. */
const AFTER: Record<Change, string> = {
  voice: 'ben+old', clear: '-+old', addCue: 'zed+new', removeCue: 'zed+old', stageOn: '-#', stageOff: 'ben+old',
};

describe('Undo of a removed cue, after a later change', () => {
  beforeEach(() => vi.clearAllMocks());

  const cases = (Object.keys(AFTER) as Change[]).flatMap((change) => (['line', 'part'] as Scope[]).map((scope) => [change, scope] as const));

  it.each(cases)('%s on the %s', async (change, scope) => {
    const server = fakeServer({ voice: 'zed', data: cued('old') });
    vi.mocked(api.fetchScriptView).mockImplementation(async () => server.view());
    vi.mocked(api.saveScriptAssignments).mockImplementation(async (_id, payload) => server.apply(payload));
    const removed = cuesUnder({ lineIds: ['a'] }, server.spans());
    server.apply({ base_revision_id: null, assignments: [{ span_ids: ['a'], character_id: 'zed', speaker_profile_name: null, performance_data: null }] });
    later(server, change, scope);

    await restoreCues('ch-1', removed);

    const expected = ['one', 'two', 'three', 'four', 'five.']
      .map((word) => `${word}:${scope === 'line' || word === 'two' ? AFTER[change] : 'zed+old'}`);
    expect(server.words()).toBe(`${expected.join(' ')} six:- seven.:-`);
  });

  it('after a removal from some words, puts the cue back on those words only', async () => {
    const server = fakeServer({ voice: 'zed', data: cued('old') });
    vi.mocked(api.fetchScriptView).mockImplementation(async () => server.view());
    vi.mocked(api.saveScriptAssignments).mockImplementation(async (_id, payload) => server.apply(payload));
    const range = { start_span_id: 'a', start_offset: 4, end_span_id: 'a', end_offset: 7 };
    const removed = cuesUnder({ range }, server.spans());
    server.apply({ base_revision_id: null, assignments: [], range_assignments: [{ ...range, character_id: 'zed', speaker_profile_name: null, performance_data: null }] });
    later(server, 'stageOn', 'part');

    await restoreCues('ch-1', removed);

    expect(server.words()).toBe('one:zed+old two:-# three:zed+old four:zed+old five.:zed+old six:- seven.:-');
  });
});
