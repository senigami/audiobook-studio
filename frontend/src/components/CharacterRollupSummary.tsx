import React from 'react';
import type { CharacterRollupCounts, CharacterRollupRow } from '@/types';

const CASCADE_LABELS: Record<CharacterRollupRow['voice_source'], string> = {
  character: 'Own voice',
  chapter: 'Uses the chapter voice',
  book: 'Uses the book voice',
  mixed: 'Uses the chapter or book voice',
  default: 'Uses the default voice',
};

/** "12 lines, 340 words" plus where the voice comes from, as one muted line. */
export const CharacterRollupSummary: React.FC<{
  counts: CharacterRollupCounts | undefined;
  voiceSource?: CharacterRollupRow['voice_source'];
}> = ({ counts, voiceSource }) => {
  if (!counts) return null;
  const lines = `${counts.line_count} ${counts.line_count === 1 ? 'line' : 'lines'}`;
  const words = `${counts.word_count} ${counts.word_count === 1 ? 'word' : 'words'}`;
  const parts = [lines, words];
  if (voiceSource) parts.push(CASCADE_LABELS[voiceSource]);
  if (counts.overridden_line_count > 0) {
    parts.push(`${counts.overridden_line_count} with their own voice`);
  }
  return (
    <div className="character-rollup" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
      {parts.join(' · ')}
    </div>
  );
};
