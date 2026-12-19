import type React from 'react';
import type { ScriptSpan } from '@/types';
import { isStageDirection, spanCue } from '@/pages/ChapterEditor/castBrush';
import type { GutterGlyph } from './index';

function excerpt(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > 40 ? `${trimmed.slice(0, 40)}…` : trimmed;
}

/** Cast's glyphs for one line: stage direction, or a cue that reopens its editor. */
export function castGlyphsForSpan(
  span: ScriptSpan,
  onOpenCue?: (spanId: string, event: React.MouseEvent<HTMLButtonElement>) => void,
): GutterGlyph[] {
  if (isStageDirection(span)) {
    return [{ segmentId: span.id, kind: 'stage', label: `Stage direction: ${excerpt(span.text)}` }];
  }
  if (spanCue(span)) {
    return [{
      segmentId: span.id,
      kind: 'cue',
      label: `Performance cue on “${excerpt(span.text)}”`,
      onClick: onOpenCue ? (event) => onOpenCue(span.id, event) : undefined,
    }];
  }
  return [];
}
