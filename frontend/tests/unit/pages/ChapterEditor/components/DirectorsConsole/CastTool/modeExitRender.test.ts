import { describe, expect, it } from 'vitest';
import {
  changedSpanIds, markSaved, markSavedOutside, markSent, stopTracking, trackCast,
} from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/modeExitRender';
import type { ScriptSpan } from '@/types';

const span = (id: string, character_id: string | null, text = `${id}.`) => ({ id, text, character_id, speaker_profile_name: null }) as ScriptSpan;
const paint = (id: string, before: ScriptSpan[], after: ScriptSpan[]) => ({
  body: { assignments: [{ span_ids: [id], character_id: null, speaker_profile_name: null }], range_assignments: [] }, before, after,
});

describe('what leaving Cast renders', () => {
  it('renders a new line painted while the render that brought it was being sent', async () => {
    const tracker = trackCast('ch', [span('a', null)]);
    let answer!: (spans: ScriptSpan[]) => void;
    markSent(tracker, new Promise((resolve) => { answer = resolve; }), new Set(['a']));
    const arrived = [span('a', null), span('new', null)];
    const painted = [span('a', null), span('new', 'mara')];
    markSaved(tracker, paint('new', arrived, painted));
    answer(painted);
    await tracker.sending;
    expect(changedSpanIds(tracker, painted)).toEqual(['new']);
  });

  it('renders a new line whose paint saves only after that render is accepted', async () => {
    const tracker = trackCast('ch', [span('a', null)]);
    const arrived = [span('a', null), span('new', null)];
    const painted = [span('a', null), span('new', 'mara')];
    markSent(tracker, Promise.resolve(painted), new Set(['a']));
    await tracker.sending;
    markSaved(tracker, paint('new', arrived, painted));
    expect(changedSpanIds(tracker, painted)).toEqual(['new']);
  });

  it('renders a line that took in painted words while a render was being sent', async () => {
    const before = [span('a', 'mara', 'He said '), span('b', null, 'hello.')];
    const joined = [span('a', 'mara', 'He said hello.')];
    const tracker = trackCast('ch', before);
    let answer!: (spans: ScriptSpan[]) => void;
    markSent(tracker, new Promise((resolve) => { answer = resolve; }));
    markSaved(tracker, paint('b', before, joined));
    answer(joined);
    await tracker.sending;
    expect(changedSpanIds(tracker, joined)).toEqual(['a']);
  });

  it('counts a line painted before the render as rendered', async () => {
    const after = [span('a', 'mara')];
    const tracker = trackCast('ch', [span('a', null)]);
    markSaved(tracker, paint('a', [span('a', null)], after));
    markSent(tracker, Promise.resolve(after));
    await tracker.sending;
    expect(changedSpanIds(tracker, after)).toEqual([]);
  });

  it('records a save made outside the paint queue only in the Cast now open on that chapter', () => {
    const first = trackCast('ch', [span('a', null)]);
    stopTracking(first);
    const now = trackCast('ch', [span('a', null)]);
    const after = [span('a', 'mara')];
    markSavedOutside('other', paint('a', [span('a', null)], after));
    expect(changedSpanIds(now, after)).toEqual([]);
    markSavedOutside('ch', paint('a', [span('a', null)], after));
    expect(changedSpanIds(now, after)).toEqual(['a']);
    expect(changedSpanIds(first, after)).toEqual([]);
  });
});
