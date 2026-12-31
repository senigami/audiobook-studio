import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { stageDirectionData } from '@/pages/ChapterEditor/castBrush';
import { cuesUnder, restoreCues } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/cueUndo';
import { MutationCollector } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/MutationCollector';
import type { PerformanceData } from '@/types/performanceScript';
import type { ScriptAssignmentsUpdate, ScriptSpan, ScriptViewResponse } from '@/types';
import { cued } from './fakeChapter';

vi.mock('@/api', () => ({ api: { saveScriptAssignments: vi.fn(), fetchScriptView: vi.fn() } }));

const lines = (rows: [string, string, PerformanceData?][]) => rows.map(([id, text, data], order_index) => (
  { id, order_index, text, character_id: null, speaker_profile_name: null, performance_data: data ?? null } as unknown as ScriptSpan
));
const view = (spans: ScriptSpan[]) => ({ base_revision_id: 'r2', spans }) as unknown as ScriptViewResponse;

/** "Yes. No. Hm. No. Go.", and the same after another tab adds "Hm. No." in front. */
const seenLines = (data?: PerformanceData) => lines([['l1', 'Yes.'], ['l2', 'No.'], ['l3', 'Hm.'], ['l4', 'No.', data], ['l5', 'Go.']]);
const added = (seen: ScriptSpan[]) => [...lines([['x1', 'Hm.'], ['x2', 'No.']]), ...seen.map((span) => ({ ...span, order_index: span.order_index + 2 }))];

const word = { start_span_id: 'l4', start_offset: 0, end_span_id: 'l4', end_offset: 3 };
const none = { character_id: null, speaker_profile_name: null };

function setup(now: ScriptSpan[]) {
  const callbacks = {
    getRevisionId: () => 'r', adoptRevision: vi.fn(), onFlushSuccess: vi.fn(), onConflict: vi.fn(),
    onError: vi.fn(), reload: vi.fn(async () => now),
  };
  const collector = new MutationCollector('ch-1', callbacks, 100_000);
  collector.see(now);
  vi.mocked(api.saveScriptAssignments).mockResolvedValue(view(now));
  return { collector, callbacks };
}

/** The ids of every line the saves wrote to. */
const written = () => vi.mocked(api.saveScriptAssignments).mock.calls.flatMap(([, payload]: [string, ScriptAssignmentsUpdate]) => [
  ...(payload.assignments ?? []).flatMap((a) => a.span_ids),
  ...(payload.range_assignments ?? []).map((r) => r.start_span_id),
]);

describe('a change to a repeated line, after text was added earlier', () => {
  beforeEach(() => vi.clearAllMocks());

  const changes = [
    ['add cue', cued('soft'), true],
    ['remove cue', null, true],
    ['voice', undefined, false],
  ] as const;

  it.each(changes)('%s on the whole line lands on the line clicked', async (_kind, data, cueOnly) => {
    const seen = seenLines(cued('old'));
    const { collector } = setup(added(seen));
    collector.enqueueAssign({ span_ids: ['l4'], ...none, ...(data === undefined ? { character_id: 'anna' } : { performance_data: data }) }, seen, cueOnly);
    await collector.flush();

    expect(written()).toEqual(['l4']);
  });

  it.each(changes)('%s on the words lands on the line clicked', async (_kind, data, cueOnly) => {
    const seen = seenLines(cued('old'));
    const { collector } = setup(added(seen));
    collector.enqueueRangeAssign({ ...word, ...none, ...(data === undefined ? { character_id: 'anna' } : { performance_data: data }) }, seen, cueOnly);
    await collector.flush();

    expect(written()).toEqual(['l4']);
  });

  it('a cue still turns the stage direction clicked back into speech', async () => {
    const seen = seenLines(stageDirectionData());
    const { collector } = setup(added(seen));
    collector.enqueueAssign({ span_ids: ['l4'], ...none, performance_data: cued('soft') }, seen, true);
    await collector.flush();

    expect(written()).toEqual(['l4']);
  });

  it('Undo puts the cue back on the line it came from', async () => {
    const seen = seenLines(cued('old'));
    const removed = cuesUnder({ lineIds: ['l4'] }, seen);
    const now = added(seenLines(cued(null)));
    vi.mocked(api.fetchScriptView).mockResolvedValue(view(now));
    vi.mocked(api.saveScriptAssignments).mockResolvedValue(view(now));

    await restoreCues('ch-1', removed);

    expect(written()).toEqual(['l4']);
  });
});

describe('the cue a removal takes away', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(['line', 'words'])('is the one on the %s when it is removed, not the one seen', async (scope) => {
    const seen = seenLines(cued('old'));
    const { collector } = setup(seenLines(cued('newer')));
    const onSaved = vi.fn();
    const removal = { ...none, performance_data: null };
    if (scope === 'line') collector.enqueueAssign({ span_ids: ['l4'], ...removal }, seen, true, undefined, onSaved);
    else collector.enqueueRangeAssign({ ...word, ...removal }, seen, true, undefined, onSaved);
    await collector.flush();

    expect(onSaved.mock.calls[0][0]).toMatchObject([{ id: 'l4', data: cued('newer') }]);
  });
});
