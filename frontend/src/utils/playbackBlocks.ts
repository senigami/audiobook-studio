import type { AudioGroup } from '@/types';
import type { ChunkGroup } from '@/utils/chunkGroups';

/**
 * The one definition of a playback block. A segment's block is its
 * AudioGroup when it has one, else the members of its ChunkGroup that are not
 * in any AudioGroup, else the segment alone. An AudioGroup always wins, so a
 * partly rendered chunk never swallows a rendered group's segments.
 * Membership is limited to ids present in the queue and kept in queue order,
 * so a block's leader is its first member in the queue.
 */
export function getBlockMembers(
  segmentId: string,
  queue: string[],
  audioGroups: AudioGroup[],
  chunkGroups: ChunkGroup[],
): string[] {
  const audioGroup = audioGroups.find((group) => group.span_ids.includes(segmentId));
  if (audioGroup) {
    return queue.filter((id) => audioGroup.span_ids.includes(id));
  }
  const chunkGroup = chunkGroups.find((group) => group.segments.some((segment) => segment.id === segmentId));
  if (!chunkGroup) return [segmentId];
  const chunkIds = chunkGroup.segments
    .map((segment) => segment.id)
    .filter((id) => id === segmentId || !audioGroups.some((group) => group.span_ids.includes(id)));
  return queue.filter((id) => chunkIds.includes(id));
}

export interface PlaybackBlocks {
  /** One id per block, in queue order: each block's first member. */
  leaders: string[];
  /** Every member of each block, keyed by its leader. */
  membersByLeader: Map<string, string[]>;
}

/** Splits a per-segment playback queue into blocks, in queue order. */
export function buildPlaybackBlocks(
  queue: string[],
  audioGroups: AudioGroup[],
  chunkGroups: ChunkGroup[],
): PlaybackBlocks {
  const consumed = new Set<string>();
  const leaders: string[] = [];
  const membersByLeader = new Map<string, string[]>();
  queue.forEach((segmentId) => {
    if (consumed.has(segmentId)) return;
    const members = getBlockMembers(segmentId, queue, audioGroups, chunkGroups);
    leaders.push(segmentId);
    membersByLeader.set(segmentId, members);
    members.forEach((id) => consumed.add(id));
  });
  return { leaders, membersByLeader };
}
