import { describe, expect, it } from 'vitest';
import { markWordsPainted, trackCast } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/modeExitRender';
import type { ScriptSpan } from '@/types';

const line = (id: string, order_index: number, text: string) => ({ id, order_index, text, character_id: null, speaker_profile_name: null }) as unknown as ScriptSpan;

describe('a word paint made before a redraw', () => {
  it('marks the line that holds the words now', () => {
    const seen = [line('a', 0, 'sat down')];
    const now = [line('a', 0, 'sat '), line('n1', 1, 'down')];
    const tracker = trackCast('c1', now);

    markWordsPainted(tracker, now, { start_span_id: 'a', start_offset: 4, end_span_id: 'a', end_offset: 8 }, seen);

    expect([...tracker.voiceBySpanId.keys()]).toEqual(['a']);
  });
});
