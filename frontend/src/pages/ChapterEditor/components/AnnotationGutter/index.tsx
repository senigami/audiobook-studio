import React from 'react';
import { Clapperboard, MessageSquare, Pin, Sparkles } from 'lucide-react';

/** stage and cue come from Cast's annotations; note and pin from Listen. */
export type GutterGlyphKind = 'stage' | 'cue' | 'note' | 'pin';

export interface GutterGlyph {
  segmentId: string;
  kind: GutterGlyphKind;
  /** Accessible name and tooltip. */
  label: string;
  /** When set the glyph is a button (a cue glyph reopens the Cue Editor). */
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
}

const ICONS: Record<GutterGlyphKind, typeof Clapperboard> = {
  stage: Clapperboard,
  cue: Sparkles,
  note: MessageSquare,
  pin: Pin,
};

/**
 * The narrow column at the left edge of the canvas that marks annotated
 * lines: a clapperboard for a stage direction, a sparkle for a performance
 * cue, a speech bubble for a listening note and a pin for a session pin. It
 * knows nothing about where glyphs come from; callers build them
 * (castGlyphsForSpan for Cast, listenGlyphsForSpan for Listen). An empty row still reserves the column so
 * text never shifts when a glyph appears.
 */
export const AnnotationGutter: React.FC<{ glyphs: GutterGlyph[] }> = ({ glyphs }) => (
  <div className="annotation-gutter" data-testid="annotation-gutter">
    {glyphs.map((glyph) => {
      const Icon = ICONS[glyph.kind];
      const testId = `gutter-glyph-${glyph.kind}-${glyph.segmentId}`;
      if (glyph.onClick) {
        return (
          <button
            key={`${glyph.kind}-${glyph.segmentId}`}
            type="button"
            className={`annotation-gutter__glyph annotation-gutter__glyph--${glyph.kind}`}
            title={glyph.label}
            aria-label={glyph.label}
            data-testid={testId}
            data-press={glyph.kind}
            data-press-span={glyph.segmentId}
            onClick={(event) => {
              event.stopPropagation();
              glyph.onClick?.(event);
            }}
          >
            <Icon size={12} aria-hidden="true" />
          </button>
        );
      }
      return (
        <span
          key={`${glyph.kind}-${glyph.segmentId}`}
          className={`annotation-gutter__glyph annotation-gutter__glyph--${glyph.kind}`}
          title={glyph.label}
          role="img"
          aria-label={glyph.label}
          data-testid={testId}
        >
          <Icon size={12} aria-hidden="true" />
        </span>
      );
    })}
  </div>
);
