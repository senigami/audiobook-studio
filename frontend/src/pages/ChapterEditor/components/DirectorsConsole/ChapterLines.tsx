import React, { useEffect, useMemo, useRef } from 'react';
import type { Character, ScriptSpan, ScriptViewResponse } from '@/types';
import { useRovingTabindex } from '@/hooks/useRovingTabindex';
import { AnnotationGutter, type GutterGlyph } from '@/pages/ChapterEditor/components/AnnotationGutter';
import { isStageDirection, spanCue } from '@/pages/ChapterEditor/castBrush';
import { formatCueDisplay } from './CastTool/cueFormat';

export interface ChapterLinesProps {
  script: ScriptViewResponse;
  characters: Character[];
  /** Accessible name of the line group, including how to use it. */
  label: string;
  /** Lines that take part in clicks and arrow keys; the rest are shown only. */
  isNavigable: (span: ScriptSpan) => boolean;
  onActivate: (span: ScriptSpan) => void;
  /** The line playing now (Listen): highlighted and marked current. */
  activeSpanId?: string | null;
  glyphsFor?: (span: ScriptSpan) => GutterGlyph[];
  /** When it returns a node, that node replaces the line (Revise's inline editor). */
  renderEditor?: (span: ScriptSpan) => React.ReactNode | null;
  /** A quiet mark after the line, e.g. Revise's "runs long" badge. */
  renderTrailing?: (span: ScriptSpan) => React.ReactNode;
  /**
   * A control at the left of a line (Revise's Play). When given, each line sits
   * on its own row. tabIndex follows the line, so the text stays one tab stop.
   */
  renderLeading?: (span: ScriptSpan, tabIndex: 0 | -1) => React.ReactNode;
  lineLabel?: (span: ScriptSpan) => string | undefined;
  /** Called when a line takes keyboard focus. */
  onFocusLine?: (span: ScriptSpan) => void;
  /** Receives each line's element, for scrolling the playing line into view. */
  registerLine?: (spanId: string, el: HTMLElement | null) => void;
  testId?: string;
  /** Replaces a line's words, e.g. Casting Call's marked quotations. */
  renderText?: (span: ScriptSpan) => React.ReactNode;
  /** An extra class for a line, e.g. Listen's noted lines. */
  lineClassName?: (span: ScriptSpan) => string;
}

/**
 * The chapter as reading text for Listen and Revise: paragraphs in the serif
 * column, each character line underlined in its speaker's color (ADR-0015;
 * narrator lines plain), stage
 * directions small and italic, a cue as a quiet capsule before its line, and
 * the annotation gutter at the left edge.
 *
 * The lines are one tab stop (roving tabindex): Tab enters the text, the
 * arrow keys move line to line, Home and End jump to the ends, and Enter or
 * Space acts on the line. Lines a mode cannot act on are skipped.
 */
export const ChapterLines: React.FC<ChapterLinesProps> = ({
  script,
  characters,
  label,
  isNavigable,
  onActivate,
  activeSpanId = null,
  glyphsFor,
  renderEditor,
  renderTrailing,
  renderLeading,
  lineLabel,
  onFocusLine,
  registerLine,
  testId = 'chapter-lines',
  renderText,
  lineClassName,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const spanById = useMemo(() => new Map(script.spans.map((span) => [span.id, span])), [script.spans]);
  const charById = useMemo(() => new Map(characters.map((char) => [char.id, char])), [characters]);

  // Paragraph order is reading order; spans not in any paragraph still show.
  const paragraphs = useMemo(() => {
    const listed = new Set(script.paragraphs.flatMap((para) => para.span_ids));
    const extra = script.spans.filter((span) => !listed.has(span.id));
    const result = script.paragraphs.map((para) => ({
      id: para.id,
      spans: para.span_ids.map((id) => spanById.get(id)).filter((span): span is ScriptSpan => Boolean(span)),
    }));
    if (extra.length > 0) result.push({ id: 'unparagraphed', spans: extra });
    return result;
  }, [script.paragraphs, script.spans, spanById]);

  const navigable = useMemo(
    () => paragraphs.flatMap((para) => para.spans).filter((span) => isNavigable(span)),
    [paragraphs, isNavigable],
  );
  const navIndexById = useMemo(() => new Map(navigable.map((span, index) => [span.id, index])), [navigable]);

  const roving = useRovingTabindex({
    itemCount: navigable.length,
    onActivate: (index) => {
      const span = navigable[index];
      if (span) onActivate(span);
    },
  });

  // The tab stop follows the playing line, unless the listener is moving
  // through the text with the keyboard right now.
  const { setActiveIndex } = roving;
  useEffect(() => {
    if (!activeSpanId) return;
    const index = navIndexById.get(activeSpanId);
    if (index === undefined) return;
    if (containerRef.current?.contains(document.activeElement)) return;
    setActiveIndex(index, { focus: false });
  }, [activeSpanId, navIndexById, setActiveIndex]);

  const renderLine = (span: ScriptSpan) => {
    const editor = renderEditor?.(span);
    if (editor) {
      return (
        <div key={span.id} className="chapter-lines__editor" data-testid={`line-editor-${span.id}`}>
          {editor}
        </div>
      );
    }
    const char = span.character_id ? charById.get(span.character_id) : undefined;
    const stage = isStageDirection(span);
    const cue = stage ? null : spanCue(span);
    const navIndex = navIndexById.get(span.id);
    const item = navIndex !== undefined ? roving.getItemProps(navIndex) : undefined;
    const playing = span.id === activeSpanId;
    const classes = [
      'chapter-lines__line',
      stage ? 'chapter-lines__line--stage' : char ? 'chapter-lines__line--character' : 'chapter-lines__line--narrator',
      // Only a line that carries a voice colour is underlined (M3); the
      // narrator's lines read as plain text.
      !stage && char?.color ? 'chapter-lines__line--voiced' : '',
      item ? 'chapter-lines__line--navigable' : '',
      playing ? 'chapter-lines__line--playing' : '',
      lineClassName?.(span) ?? '',
    ].filter(Boolean).join(' ');
    const style = char?.color ? ({ '--line-accent': char.color } as React.CSSProperties) : undefined;

    const line = (
      <span
        key={span.id}
        className={classes}
        style={style}
        data-testid={`line-${span.id}`}
        data-span-id={span.id}
        {...(item ? {
          role: 'button',
          tabIndex: item.tabIndex,
          'aria-current': playing ? ('true' as const) : undefined,
          'aria-label': lineLabel?.(span),
          onKeyDown: item.onKeyDown,
          onFocus: () => {
            item.onFocus();
            onFocusLine?.(span);
          },
          onClick: () => {
            roving.setActiveIndex(navIndex!, { focus: false });
            onActivate(span);
          },
          ref: (el: HTMLElement | null) => {
            item.ref(el);
            registerLine?.(span.id, el);
          },
        } : {
          ref: (el: HTMLElement | null) => registerLine?.(span.id, el),
        })}
      >
        {cue && <span className="chapter-lines__cue">{formatCueDisplay(cue)}</span>}
        <span className="chapter-lines__text">{renderText ? renderText(span) : span.text}</span>
        {renderTrailing?.(span)}
      </span>
    );
    if (!renderLeading) return line;
    return (
      <div key={span.id} className="chapter-lines__row">
        <span className="chapter-lines__leading">{renderLeading(span, item?.tabIndex === 0 ? 0 : -1)}</span>
        <div className="chapter-lines__row-text">{line}</div>
      </div>
    );
  };

  return (
    <div ref={containerRef} className="chapter-lines" role="group" aria-label={label} data-testid={testId}>
      {paragraphs.map((para) => (
        <div key={para.id} className="chapter-lines__paragraph">
          <div className="chapter-lines__gutter">
            <AnnotationGutter glyphs={glyphsFor ? para.spans.flatMap((span) => glyphsFor(span)) : []} />
          </div>
          <div className="chapter-lines__body">
            {para.spans.map((span, index) => (
              <React.Fragment key={span.id}>
                {!renderLeading && index > 0 && !/\s$/.test(para.spans[index - 1].text) ? ' ' : null}
                {renderLine(span)}
              </React.Fragment>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};
