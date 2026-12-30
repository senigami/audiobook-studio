import { describe, expect, it } from 'vitest';
import { countRenderedChapters, summarizeChapterProgress } from '@/app/layout/bookToolbarModel';
import type { Chapter } from '@/types';

describe('the rendered-chapters count', () => {
  it('is the same for the header and the page: a chapter with every line done but no chapter audio does not count', () => {
    const chapters = [
      { id: 'a', audio_status: 'done' },
      { id: 'b', audio_status: 'unprocessed', total_segments_count: 3, done_segments_count: 3 },
    ] as unknown as Chapter[];
    expect(countRenderedChapters(chapters)).toBe(1);
    expect(summarizeChapterProgress(chapters, {})).toBe('1 of 2 chapters rendered');
  });
});
