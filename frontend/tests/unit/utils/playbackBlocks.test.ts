import { describe, expect, it } from 'vitest';
import { buildPlaybackBlocks, getBlockMembers } from '@/utils/playbackBlocks';

const seg = (id: string) => ({ id }) as any;
const audioGroup = (id: string, spanIds: string[]) => ({ id, span_ids: spanIds }) as any;
const chunkGroup = (ids: string[]) => ({ segments: ids.map(seg) }) as any;

describe('playback blocks', () => {
  it('keeps blocks in queue order even when an AudioGroup comes later in the chapter', () => {
    const blocks = buildPlaybackBlocks(['s1', 's2', 's3'], [audioGroup('g1', ['s2', 's3'])], []);
    expect(blocks.leaders).toEqual(['s1', 's2']);
    expect(blocks.membersByLeader.get('s2')).toEqual(['s2', 's3']);
    expect(blocks.membersByLeader.get('s1')).toEqual(['s1']);
  });

  it('falls back to the ChunkGroup when a segment has no AudioGroup', () => {
    const blocks = buildPlaybackBlocks(['s1', 's2', 's3'], [], [chunkGroup(['s1', 's2']), chunkGroup(['s3'])]);
    expect(blocks.leaders).toEqual(['s1', 's3']);
    expect(blocks.membersByLeader.get('s1')).toEqual(['s1', 's2']);
  });

  it('prefers the AudioGroup over the ChunkGroup for a segment in both', () => {
    expect(
      getBlockMembers('s2', ['s1', 's2', 's3'], [audioGroup('g1', ['s2'])], [chunkGroup(['s1', 's2', 's3'])]),
    ).toEqual(['s2']);
  });

  it('never lets a ChunkGroup swallow segments that belong to an AudioGroup', () => {
    const blocks = buildPlaybackBlocks(
      ['s1', 's2', 's3'],
      [audioGroup('g1', ['s2', 's3'])],
      [chunkGroup(['s1', 's2', 's3'])],
    );
    expect(blocks.leaders).toEqual(['s1', 's2']);
    expect(blocks.membersByLeader.get('s1')).toEqual(['s1']);
    expect(blocks.membersByLeader.get('s2')).toEqual(['s2', 's3']);
  });

  it('limits members to ids present in the queue', () => {
    expect(getBlockMembers('s1', ['s1', 's3'], [audioGroup('g1', ['s1', 's2', 's3'])], [])).toEqual(['s1', 's3']);
  });
});
