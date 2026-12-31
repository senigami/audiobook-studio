import React, { useMemo, useState, useRef, useEffect, useCallback } from 'react';
import { useKeptPress } from './useKeptPress';
import {
  BookOpen,
  AlignLeft,
  Eye,
  Hash,
  Play,
  WandSparkles,
  RotateCcw,
  UserPlus,
} from 'lucide-react';
import type {
  ScriptViewResponse,
  Character,
  SpeakerProfile,
  ScriptSpan,
  ScriptRenderBatch,
  ScriptRangeAssignment,
  TtsEngine,
} from '@/types';
import { getVariantDisplayName, getVoiceProfileEngine, formatVoiceEngineLabel } from '@/utils/voiceProfiles';
import { firstStartEngine, firstStartReason } from '@/utils/firstStart';
import { computeSpanRenderProgress, batchEngineStatus as computeBatchEngineStatus } from '@/pages/ChapterEditor/scriptViewProgress';
import { AnnotationGutter } from '@/pages/ChapterEditor/components/AnnotationGutter';
import { castGlyphsForSpan } from '@/pages/ChapterEditor/components/AnnotationGutter/castGlyphs';
import { isStageDirection, spanCue, wordBoundsAtOffset, type BrushSize, type PaintTarget } from '@/pages/ChapterEditor/castBrush';
import { toCodePointOffset } from '@/utils/codePoints';
import { formatCueDisplay } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/cueFormat';
import { VoicePreviewButton } from '@/components/VoicePreviewButton';
import { useRovingTabindex } from '@/hooks/useRovingTabindex';
import '@/pages/ChapterEditor/components/ScriptView.css';

/** Where a popover anchored to a line should sit (viewport coordinates). */
export interface LineAnchor {
  top: number;
  left: number;
  bottom: number;
}

function anchorOf(el: Element | null): LineAnchor | null {
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  return { top: rect.top, left: rect.left, bottom: rect.bottom };
}

const POPOVER_HEIGHT = 40;

/** The top edge of what the reader can see of `el`, in viewport coordinates. */
function visibleTop(el: HTMLElement): number {
  let top = 0;
  for (let node: HTMLElement | null = el; node && node !== document.body; node = node.parentElement) {
    if (/auto|scroll|hidden|clip/.test(getComputedStyle(node).overflowY)) top = Math.max(top, node.getBoundingClientRect().top);
  }
  return top;
}

/** Above the selected words, or below them when there is no room above. */
function popoverPlace(range: Range, container: HTMLElement): { top: number; left: number } {
  const words = range.getBoundingClientRect();
  const box = container.getBoundingClientRect();
  const fitsAbove = words.top - POPOVER_HEIGHT >= visibleTop(container);
  return {
    top: (fitsAbove ? words.top - POPOVER_HEIGHT : words.bottom + 8) - box.top,
    left: words.left - box.left + words.width / 2,
  };
}

/**
 * Character offset of a click inside a line's own text, or null when the
 * browser cannot say (no caret API, or the click landed outside the text).
 */
function caretOffsetInText(textEl: Element, clientX: number, clientY: number): number | null {
  const doc = textEl.ownerDocument as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  let node: Node | null = null;
  let offset = 0;
  const position = doc.caretPositionFromPoint?.(clientX, clientY);
  if (position) {
    node = position.offsetNode;
    offset = position.offset;
  } else {
    const range = doc.caretRangeFromPoint?.(clientX, clientY);
    if (range) {
      node = range.startContainer;
      offset = range.startOffset;
    }
  }
  if (!node || !textEl.contains(node)) return null;
  const before = doc.createRange();
  before.setStart(textEl, 0);
  before.setEnd(node, offset);
  return before.toString().length;
}

/** Map a displayed word to source offsets, using unchanged edges first. */
function sourceWordBounds(source: string, displayed: string, offset: number): { start: number; end: number } | null {
  const word = wordBoundsAtOffset(displayed, offset);
  if (!word) return null;
  if (source === displayed) return word;
  let prefix = 0;
  while (prefix < source.length && prefix < displayed.length && source[prefix] === displayed[prefix]) prefix++;
  let suffix = 0;
  while (suffix < source.length - prefix && suffix < displayed.length - prefix &&
    source[source.length - 1 - suffix] === displayed[displayed.length - 1 - suffix]) suffix++;
  if (word.end <= prefix) return wordBoundsAtOffset(source, word.start);
  if (word.start >= displayed.length - suffix) {
    return wordBoundsAtOffset(source, word.start + source.length - displayed.length);
  }
  // Changed text has no reliable character mapping. Use its word position.
  const wordIndex = (displayed.slice(0, word.start).match(/\S+/g) ?? []).length;
  const sourceWord = Array.from(source.matchAll(/\S+/g))[wordIndex];
  return sourceWord ? { start: sourceWord.index!, end: sourceWord.index! + sourceWord[0].length } : null;
}

/**
 * Snap a raw character offset to the nearest enclosing word boundary.
 *
 * A "word" is a maximal run of non-whitespace characters, so trailing
 * punctuation with no preceding space (e.g. `Marcus,`) stays with the word.
 * A `start` offset snaps backward and an `end` offset snaps forward, so the
 * selection only ever grows to whole-word boundaries. Offsets at the text's
 * own edges, or already sitting between two runs, are returned unchanged.
 *
 * IMPORTANT: this is the frontend twin of the authoritative backend snapping in
 * `app/domain/chapters/operations.py` (`_apply_range_assignment`). The two MUST
 * stay algorithmically identical — the backend enforces the real guarantee;
 * this only keeps the popover preview and posted range in sync with it.
 *
 * Whitespace here is JS `/\s/`; the backend twin uses Python `str.isspace()`.
 * The definitions differ only at exotic codepoints (U+FEFF is JS-only whitespace;
 * U+0085 / U+001C-1F are Python-only). Because the backend snaps last and is
 * authoritative, a disagreement can never produce a mid-word split; the
 * guarantee is word-level integrity only. It can shift which words a
 * selection covers (dropping one as well as adding one), and so can an
 * offset in the wrong unit. Offsets here are UTF-16 units; post them through
 * `snapOffsetForServer`, which converts to the code points the server counts.
 * `tests/fixtures/snap_parity.json` pins both twins, divergence included.
 * Don't "fix" the divergence without changing the design-doc spec, which
 * defines both classes literally.
 */
export function snapOffsetToWordBoundary(
  text: string,
  offset: number,
  boundary: 'start' | 'end'
): number {
  if (offset <= 0 || offset >= text.length) return offset;
  const isWhitespace = (c: string) => /\s/.test(c);
  if (isWhitespace(text[offset - 1]) || isWhitespace(text[offset])) return offset;
  let start = offset;
  while (start > 0 && !isWhitespace(text[start - 1])) start--;
  let end = offset;
  while (end < text.length && !isWhitespace(text[end])) end++;
  return boundary === 'start' ? start : end;
}

/** Snap a DOM (UTF-16) offset and return it in code points, ready to post. */
export function snapOffsetForServer(text: string, offset: number, boundary: 'start' | 'end'): number {
  return toCodePointOffset(text, snapOffsetToWordBoundary(text, offset, boundary));
}

interface ScriptViewProps {
  data: ScriptViewResponse;
  characters: Character[];
  onGenerateBatch?: (spanIds: string[]) => void | Promise<void>;
  pendingSpanIds: Set<string>;
  renderingSpanIds?: Set<string>;
  queuedSpanIds?: Set<string>;
  preparingSpanIds?: Set<string>;
  /**
   * Spans whose active_segments_map entry just transitioned to phase="done"
   * (2026-07-07 fix) — a live signal that a segment finished THIS render,
   * used to keep its text lit before the next full chapter/segment DB
   * refetch catches up (which does not happen mid-render).
   */
  liveDoneSpanIds?: Set<string>;
  renderingBatchProgressById?: Record<string, number>;
  playingSpanId?: string | null;
  playingSpanIds?: Set<string>;
  onPlaySpan?: (spanId: string) => void;
  onAssign?: (spanIds: string[]) => void;
  /** `seen` is the lines the selection was made on; the range names words in those. */
  onAssignRange?: (range: ScriptRangeAssignment, seen: ScriptSpan[]) => void;
  activeCharacterId?: string | null;
  engines?: TtsEngine[];
  speakerProfiles?: SpeakerProfile[];
  /** Voice a line falls to when neither it nor its character has one: the chapter's, else the book's. */
  fallbackVoiceName?: string | null;
  viewMode?: 'book' | 'script' | 'stage';
  onViewModeChange?: (mode: 'book' | 'script' | 'stage') => void;
  showSafeText?: boolean;
  onShowSafeTextChange?: (next: boolean) => void;
  showNumbers?: boolean;
  onShowNumbersChange?: (next: boolean) => void;
  hideToolbarControls?: boolean;
  /**
   * Stage view opens with the chapter's voices and their samples. A host
   * whose inspector already lists them (Cast) turns this off (M3).
   */
  showStageVoices?: boolean;
  /**
   * 'canvas' drops the panel chrome so the text sits directly on the
   * workspace page; 'panel' (default) keeps the card for older hosts.
   */
  surface?: 'panel' | 'canvas';
  /** How much text one click paints when clicks route through onPaintTarget. */
  brushSize?: BrushSize;
  /** A brush is loaded: clicks paint instead of selecting. */
  paintArmed?: boolean;
  /**
   * Receives each paint click resolved to the brush size. When given, clicks
   * route here instead of onAssign.
   */
  /** `seen` is given when the lines were redrawn during the press: the target names those. */
  onPaintTarget?: (target: PaintTarget, anchor: LineAnchor | null, seen?: ScriptSpan[]) => void;
  /** Match Voice: Alt-click (or any click while armed) samples a line's voice. */
  onMatchVoice?: (span: ScriptSpan) => void;
  matchVoiceArmed?: boolean;
  /** Opens the Cue Editor for a line (gutter glyph or cue capsule). */
  onOpenCue?: (spanId: string, anchor: LineAnchor | null, seen?: ScriptSpan[]) => void;
  /** Why a line's cue will be ignored by its voice, or null. */
  cueIgnoredReason?: (span: ScriptSpan) => string | null;
  /** Show the annotation gutter and cue capsules. */
  showAnnotations?: boolean;
  /** One tab stop for all lines; arrow keys move, Enter paints. */
  keyboardNav?: boolean;
  /**
   * When provided (and non-empty): maps the *first* span_id of each render group → its
   * 1-based group number. Only spans present in this map receive a number label; all others
   * are suppressed. When absent or empty, falls back to per-span sentence numbering.
   */
  groupNumberForSpan?: Map<string, number>;
}

// ---------------------------------------------------------------------------
// ScriptSpanItem — memo'd leaf so progress-frame re-renders don't cascade to
// every span. All per-span state is passed as primitive/stable props so
// React.memo's shallow comparison can bail out on unrelated frames.
// ---------------------------------------------------------------------------
interface ScriptSpanItemProps {
  span: ScriptSpan;
  mode: 'book' | 'script' | 'stage';
  char: Character | null | undefined;
  isPending: boolean;
  isRendering: boolean;
  isQueued: boolean;
  isPreparing: boolean;
  isPlaying: boolean;
  isReady: boolean;
  canPlay: boolean;
  litCount: number;
  showCursor: boolean;
  displayText: string;
  canGenerate: boolean;
  unavailableEngine: string | null | undefined;
  anyEnginesEnabled: boolean;
  /** Set when the engine this line waits on is on its first check. */
  waitingReason: string | null;
  batchSpanIds: string[] | undefined;
  showNumbers: boolean;
  /** Resolved display number; null means use fallbackNumber; undefined means suppress entirely. */
  groupNumber: number | null | undefined;
  fallbackNumber: number;
  activeCharacterId: string | null | undefined;
  paintable: boolean;
  stageDirection: boolean;
  cueText: string;
  tabIndex?: 0 | -1;
  navIndex?: number;
  itemRef?: (el: HTMLElement | null) => void;
  onSpanClick?: (spanId: string, event: React.MouseEvent<HTMLElement>) => boolean;
  cueIgnored?: string | null;
  onOpenCue?: (spanId: string, anchor: LineAnchor | null) => void;
  onAssign?: (spanIds: string[]) => void;
  onPlaySpan?: (spanId: string) => void;
  onGenerateBatch?: (spanIds: string[]) => void | Promise<void>;
}

const ScriptSpanItem = React.memo<ScriptSpanItemProps>(({
  span,
  mode,
  char,
  isPending,
  isRendering,
  isQueued,
  isPreparing,
  isPlaying,
  isReady,
  canPlay,
  litCount,
  showCursor,
  displayText,
  canGenerate,
  unavailableEngine,
  anyEnginesEnabled,
  waitingReason,
  batchSpanIds,
  showNumbers,
  groupNumber,
  fallbackNumber,
  activeCharacterId,
  paintable,
  stageDirection,
  cueText,
  tabIndex,
  navIndex,
  itemRef,
  onSpanClick,
  onOpenCue,
  cueIgnored,
  onAssign,
  onPlaySpan,
  onGenerateBatch,
}) => {
  const isHighlighted = !!(char && activeCharacterId === char.id);
  // Stage shares Screenplay's span styling, which uses the book render classes.
  const isLineMode = mode === 'script';

  const textClassName = [
    'script-span-text',
    isLineMode
      ? (isPreparing ? 'script-span-text-preparing' : isRendering ? 'script-span-text-rendering' : isQueued ? 'script-span-text-queued' : isPending ? 'script-span-text-pending' : '')
      : (isPreparing ? 'script-span-text-book-preparing' : isRendering ? 'script-span-text-book-rendering' : isQueued ? 'script-span-text-book-queued' : isPending ? 'script-span-text-book-pending' : ''),
    isPlaying ? 'script-span-text-playing' : '',
    isReady ? 'script-span-text-ready' : 'script-span-text-muted',
  ].filter(Boolean).join(' ');

  return (
    <span
      data-span-id={span.id}
      data-testid={`script-span-${span.id}`}
      data-render-status={isPreparing ? 'preparing' : isRendering ? 'rendering' : isQueued ? 'queued' : isPending ? 'pending' : isReady ? 'rendered' : 'idle'}
      className={`script-span ${char ? 'is-assigned' : ''} ${isHighlighted ? 'is-highlighted' : ''} ${isPlaying ? 'is-playing' : ''} ${mode !== 'script' && isPreparing ? 'is-book-preparing' : ''} ${mode !== 'script' && isRendering && !isPreparing ? 'is-book-rendering' : ''} ${mode !== 'script' && isQueued ? 'is-book-queued' : ''} ${mode !== 'script' && isPending && !isRendering && !isQueued ? 'is-book-pending' : ''} ${isLineMode && isPreparing ? 'is-preparing' : ''} ${isLineMode && isRendering && !isPreparing ? 'is-rendering' : ''} ${isLineMode && isQueued ? 'is-queued' : ''} ${isLineMode && isPending && !isRendering && !isQueued ? 'is-pending' : ''} ${paintable ? 'is-paintable' : ''} ${stageDirection ? 'is-stage-direction' : ''} ${cueText ? 'has-cue' : ''}`}
      style={char ? ({ '--script-span-accent': char.color } as React.CSSProperties) : undefined}
      tabIndex={tabIndex}
      data-nav-index={navIndex}
      ref={itemRef}
      onClick={(e) => {
        const selection = window.getSelection();
        if (selection && !selection.isCollapsed) return;
        if (onSpanClick) {
          if (onSpanClick(span.id, e)) e.stopPropagation();
          return;
        }
        if (activeCharacterId) {
          e.stopPropagation();
          onAssign?.([span.id]);
        }
      }}
    >
      {showNumbers && groupNumber !== undefined && (
        <span className="script-span-number" data-testid="span-number">
          {groupNumber ?? fallbackNumber}
        </span>
      )}

      {cueText && (
        <button
          type="button"
          className={`script-cue-capsule ${cueIgnored ? 'is-ignored' : ''}`}
          aria-label={cueIgnored ? `${cueText}. ${cueIgnored}` : undefined}
          tabIndex={-1}
          data-testid={`cue-capsule-${span.id}`}
          title={cueIgnored || 'Edit performance cue'}
          onClick={(e) => {
            e.stopPropagation();
            onOpenCue?.(span.id, anchorOf(e.currentTarget));
          }}
        >
          {cueText}
        </button>
      )}

      <span className={textClassName}>
        {mode === 'stage' && stageDirection ? '(' : null}
        {isRendering && !isPreparing
          ? <SegmentProgressText text={displayText} litCount={litCount} showCursor={showCursor} />
          : displayText}
        {mode === 'stage' && stageDirection ? ')' : null}
      </span>

      <div className="span-controls">
        <button
          className="span-control-btn"
          onClick={(e) => {
            e.stopPropagation();
            onPlaySpan?.(span.id);
          }}
          aria-label="Play audio"
          title="Play Audio"
          disabled={!canPlay}
        >
          <Play size={14} fill={canPlay ? 'currentColor' : 'none'} aria-hidden="true" />
        </button>
        <button
          className="span-control-btn"
          data-testid={`generate-span-${span.id}`}
          onClick={(e) => {
            e.stopPropagation();
            if (batchSpanIds && canGenerate) onGenerateBatch?.(batchSpanIds);
          }}
          aria-label={!canGenerate
            ? (unavailableEngine
                ? waitingReason ?? `Engine ${formatVoiceEngineLabel(unavailableEngine)} is not available. Turn it on or install it from the Engines page`
                : waitingReason ?? 'All engines disabled')
            : (!anyEnginesEnabled ? waitingReason ?? 'All engines disabled' : (isReady ? 'Rebuild segment audio' : 'Generate segment audio'))}
          title={!canGenerate
            ? (unavailableEngine
                ? waitingReason ?? `Engine ${formatVoiceEngineLabel(unavailableEngine)} is not available. Turn it on or install it from the Engines page`
                : waitingReason ?? 'All engines disabled')
            : (!anyEnginesEnabled ? waitingReason ?? 'All engines disabled' : (isReady ? 'Rebuild' : 'Generate'))}
          disabled={isPending || !canGenerate || !onGenerateBatch}
        >
          {isReady ? <RotateCcw size={14} aria-hidden="true" /> : <WandSparkles size={14} aria-hidden="true" />}
        </button>
      </div>
    </span>
  );
});

const SegmentProgressText: React.FC<{ text: string; litCount: number; showCursor: boolean }> = ({ text, litCount, showCursor }) => {
  const letters = Array.from(text);
  const safeLitCount = Math.max(0, Math.min(litCount, letters.length));
  // Cursor sits at the next character that hasn't been lit yet
  const cursorIndex = showCursor && safeLitCount < letters.length ? safeLitCount : -1;

  return (
    <>
      {letters.map((letter, index) => {
        const isCursor = index === cursorIndex;
        const isLit = index < safeLitCount;
        return (
          <span
            key={`${index}-${letter}`}
            className={[
              'script-progress-letter',
              isLit ? 'is-lit' : '',
              isCursor ? 'is-cursor' : '',
            ].filter(Boolean).join(' ')}
            style={{
              '--script-progress-letter-index': index,
            } as React.CSSProperties}
          >
            {letter}
          </span>
        );
      })}
    </>
  );
};

export const ScriptView: React.FC<ScriptViewProps> = ({
  data,
  characters,
  onGenerateBatch,
  pendingSpanIds,
  renderingSpanIds = new Set<string>(),
  queuedSpanIds = new Set<string>(),
  preparingSpanIds = new Set<string>(),
  liveDoneSpanIds = new Set<string>(),
  renderingBatchProgressById = {},
  playingSpanId = null,
  playingSpanIds,
  onPlaySpan,
  onAssign,
  onAssignRange,
  activeCharacterId,
  engines = [],
  speakerProfiles = [],
  fallbackVoiceName = null,
  viewMode: controlledViewMode,
  onViewModeChange,
  showSafeText: controlledShowSafeText,
  onShowSafeTextChange,
  showNumbers: controlledShowNumbers,
  onShowNumbersChange,
  hideToolbarControls = false,
  showStageVoices = true,
  surface = 'panel',
  brushSize = 'sentence',
  paintArmed,
  onPaintTarget,
  onMatchVoice,
  matchVoiceArmed = false,
  onOpenCue,
  cueIgnoredReason,
  showAnnotations = false,
  keyboardNav = false,
  groupNumberForSpan,
}) => {
  const anyEnginesEnabled = useMemo(() => engines.some(e => e.enabled && e.status === 'ready'), [engines]);
  const [internalViewMode, setInternalViewMode] = useState<'book' | 'script' | 'stage'>('book');
  const [internalShowSafeText, setInternalShowSafeText] = useState(false);
  const [internalShowNumbers, setInternalShowNumbers] = useState(false);
  const [pendingSelection, setPendingSelection] = useState<{ range: ScriptRangeAssignment; seen: ScriptSpan[] } | null>(null);
  const selectedRangeRef = useRef<Range | null>(null);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const viewMode = controlledViewMode ?? internalViewMode;
  const showSafeText = controlledShowSafeText ?? internalShowSafeText;
  const showNumbers = controlledShowNumbers ?? internalShowNumbers;

  const handleViewModeChange = (next: 'book' | 'script' | 'stage') => {
    if (onViewModeChange) onViewModeChange(next);
    else setInternalViewMode(next);
  };

  const handleShowSafeTextChange = () => {
    const next = !showSafeText;
    if (onShowSafeTextChange) onShowSafeTextChange(next);
    else setInternalShowSafeText(next);
  };

  const handleShowNumbersChange = () => {
    const next = !showNumbers;
    if (onShowNumbersChange) onShowNumbersChange(next);
    else setInternalShowNumbers(next);
  };

  const spanMap = useMemo(() => {
    const map = new Map<string, ScriptSpan>();
    data.spans?.forEach(span => map.set(span.id, span));
    return map;
  }, [data.spans]);

  const charMap = useMemo(() => {
    const map = new Map<string, Character>();
    characters?.forEach(character => map.set(character.id, character));
    return map;
  }, [characters]);

  const batchMap = useMemo(() => {
    const map = new Map<string, ScriptRenderBatch>();
    data.render_batches?.forEach(batch => {
      batch.span_ids.forEach(spanId => map.set(spanId, batch));
    });
    return map;
  }, [data.render_batches]);

  const audioGroupMap = useMemo(() => {
    const map = new Map<string, any>();
    data.audio_groups?.forEach(group => {
      group.span_ids.forEach((spanId: string) => map.set(spanId, group));
    });
    return map;
  }, [data.audio_groups]);

  const profileEngineMap = useMemo(() => {
    return new Map(
      speakerProfiles
        .filter(profile => !!profile?.name)
        .map(profile => [profile.name, getVoiceProfileEngine(profile) || 'unknown'])
    );
  }, [speakerProfiles]);


  const batchEngineStatus = (spanIds: string[]) =>
    computeBatchEngineStatus(spanIds, spanMap, profileEngineMap, engines, anyEnginesEnabled);

  const paragraphBySpanId = useMemo(() => {
    const map = new Map<string, string[]>();
    data.paragraphs?.forEach(para => para.span_ids.forEach(spanId => map.set(spanId, para.span_ids)));
    return map;
  }, [data.paragraphs]);

  // Keyboard order follows what is on screen: paragraphs in Book, lines in Script.
  const orderedSpanIds = useMemo(() => (
    viewMode === 'book'
      ? (data.paragraphs ?? []).flatMap(para => para.span_ids).filter(id => spanMap.has(id))
      : (data.spans ?? []).map(span => span.id)
  ), [viewMode, data.paragraphs, data.spans, spanMap]);
  const navIndexBySpanId = useMemo(() => new Map(orderedSpanIds.map((id, index) => [id, index])), [orderedSpanIds]);

  const routesPaint = Boolean(onPaintTarget);
  const paintable = routesPaint ? Boolean(paintArmed) : Boolean(activeCharacterId);

  // Click handlers read the latest props through a ref so the memoized line
  // items keep one stable callback across progress frames.
  const latestRef = useRef({ brushSize, paintArmed, onPaintTarget, onMatchVoice, matchVoiceArmed, spanMap, paragraphBySpanId, showSafeText });
  latestRef.current = { brushSize, paintArmed, onPaintTarget, onMatchVoice, matchVoiceArmed, spanMap, paragraphBySpanId, showSafeText };

  const resolvePaintTarget = (spanId: string, spanEl: HTMLElement | null, point: { x: number; y: number } | null): PaintTarget | null => {
    const current = latestRef.current;
    const span = current.spanMap.get(spanId);
    if (!span) return null;
    if (current.brushSize === 'paragraph') {
      return { kind: 'spans', spanIds: current.paragraphBySpanId.get(spanId) ?? [spanId], anchorSpanId: spanId };
    }
    if (current.brushSize === 'word' && point && spanEl) {
      const textEl = spanEl.querySelector('.script-span-text');
      const offset = textEl ? caretOffsetInText(textEl, point.x, point.y) : null;
      if (offset === null) return null;
      const displayed = current.showSafeText ? (span.sanitized_text || span.text) : span.text;
      const bounds = sourceWordBounds(span.text, displayed, offset);
      if (!bounds) return null;
      if (bounds.start === 0 && bounds.end >= span.text.length) {
        return { kind: 'spans', spanIds: [spanId], anchorSpanId: spanId };
      }
      return {
        kind: 'range',
        anchorSpanId: spanId,
        range: {
          start_span_id: spanId,
          start_offset: toCodePointOffset(span.text, bounds.start),
          end_span_id: spanId,
          end_offset: toCodePointOffset(span.text, bounds.end),
        },
      };
    }
    return { kind: 'spans', spanIds: [spanId], anchorSpanId: spanId };
  };

  const handleSpanClick = useCallback((spanId: string, event: React.MouseEvent<HTMLElement>): boolean => {
    const current = latestRef.current;
    const span = current.spanMap.get(spanId);
    if (!span) return false;
    if (current.onMatchVoice && (event.altKey || current.matchVoiceArmed)) {
      current.onMatchVoice(span);
      return true;
    }
    if (!current.paintArmed || !current.onPaintTarget) return false;
    const spanEl = event.currentTarget;
    const target = resolvePaintTarget(spanId, spanEl, { x: event.clientX, y: event.clientY });
    if (target) current.onPaintTarget(target, anchorOf(spanEl));
    return true;
  }, []);

  /**
   * What a press on the words or the cue marker means, decided from the lines
   * on screen as it starts. Other buttons only ever use the browser's click.
   */
  const pressAction = (event: React.PointerEvent): (() => void) | null => {
    const current = latestRef.current;
    const pressed = event.target as Element;
    const seen = data.spans;
    const button = pressed.closest<HTMLElement>('button');
    if (button) {
      const markedId = button.dataset.pressSpan;
      if (!markedId) return null;
      const anchor = anchorOf(button);
      return () => onOpenCue?.(markedId, anchor, seen);
    }
    const spanEl = pressed.closest<HTMLElement>('[data-span-id]');
    const spanId = spanEl?.dataset.spanId;
    if (spanEl && spanId) {
      if (current.onMatchVoice && (event.altKey || current.matchVoiceArmed)) return null;
      if (!current.paintArmed || !current.onPaintTarget) return null;
      const target = resolvePaintTarget(spanId, spanEl, { x: event.clientX, y: event.clientY });
      const anchor = anchorOf(spanEl);
      return target && (() => latestRef.current.onPaintTarget?.(target, anchor, seen));
    }
    const paragraph = pressed.closest<HTMLElement>('[data-para-id]');
    const ids = data.paragraphs?.find((para) => para.id === paragraph?.dataset.paraId)?.span_ids;
    if (!paragraph || !ids?.length || current.matchVoiceArmed || !current.paintArmed || current.brushSize !== 'paragraph') return null;
    const anchor = anchorOf(paragraph);
    return () => latestRef.current.onPaintTarget?.({ kind: 'spans', spanIds: ids, anchorSpanId: ids[0] }, anchor, seen);
  };
  const keptPress = useKeptPress(data, pressAction);

  const roving = useRovingTabindex({
    itemCount: keyboardNav ? orderedSpanIds.length : 0,
    orientation: 'both',
    onActivate: (index) => {
      const spanId = orderedSpanIds[index];
      const current = latestRef.current;
      if (!spanId || !current.paintArmed || !current.onPaintTarget) return;
      const spanEl = containerRef.current?.querySelector<HTMLElement>(`[data-nav-index="${index}"]`) ?? null;
      // No pointer, so a word brush paints the line.
      const target = current.brushSize === 'paragraph'
        ? resolvePaintTarget(spanId, spanEl, null)
        : { kind: 'spans' as const, spanIds: [spanId], anchorSpanId: spanId };
      if (target) current.onPaintTarget(target, anchorOf(spanEl));
    },
  });

  // Keys and focus are handled once on the container, so line items keep
  // primitive props and their memo holds.
  const navTargetIndex = (event: React.SyntheticEvent): number | null => {
    if (!keyboardNav) return null;
    const target = event.target as HTMLElement;
    const index = target.dataset?.navIndex;
    return index === undefined ? null : Number(index);
  };

  // Alt held shows the Match Voice cursor; the click's altKey is the real test.
  const [altHeld, setAltHeld] = useState(false);
  useEffect(() => {
    if (!onMatchVoice) return;
    const update = (event: KeyboardEvent) => setAltHeld(event.altKey);
    const reset = () => setAltHeld(false);
    window.addEventListener('keydown', update);
    window.addEventListener('keyup', update);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('keydown', update);
      window.removeEventListener('keyup', update);
      window.removeEventListener('blur', reset);
    };
  }, [onMatchVoice]);

  const isPlayingSpan = (spanId: string) => {
    if (playingSpanIds) return playingSpanIds.has(spanId);
    return playingSpanId === spanId;
  };

  const getDisplayText = (span: ScriptSpan) => showSafeText ? (span.sanitized_text || span.text) : span.text;

  const getRenderingTextProgress = (batch: ScriptRenderBatch | undefined, span: ScriptSpan) => {
    if (!batch) return { litCount: 0, showCursor: false };
    const batchSpans = batch.span_ids
      .map(spanId => spanMap.get(spanId))
      .filter((candidate): candidate is ScriptSpan => !!candidate);
    return computeSpanRenderProgress(
      batch,
      span,
      batchSpans,
      renderingBatchProgressById[batch.id] ?? 0,
      getDisplayText,
    );
  };

  const getSpanIdFromNode = (node: Node | null): string | null => {
    let curr = node;
    while (curr && curr !== containerRef.current) {
      if (curr instanceof HTMLElement && curr.dataset.spanId) {
        return curr.dataset.spanId;
      }
      curr = curr.parentNode;
    }
    return null;
  };

  const handleSelection = (event: React.MouseEvent) => {
    // Releasing on the popover must not work the selection out again from lines that may have moved.
    if ((event.target as Element).closest?.('.selection-popover')) return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || viewMode !== 'book') {
      setPendingSelection(null);
      setPopoverPos(null);
      return;
    }

    const range = selection.getRangeAt(0);
    const startSpanId = getSpanIdFromNode(range.startContainer);
    const endSpanId = getSpanIdFromNode(range.endContainer);

    if (!startSpanId || !endSpanId) {
      setPendingSelection(null);
      setPopoverPos(null);
      return;
    }

    // Snap each raw DOM offset outward to a whole-word boundary using the text
    // of the span it belongs to. Assumes range.startContainer/endContainer are
    // the span's own text node (true for the normal editing case). A currently
    // *rendering* span draws per-character nodes (SegmentProgressText), so the
    // raw offset may not map to full-span text — that pre-existing edge case is
    // out of scope for this task and intentionally not handled here.
    const startSpan = spanMap.get(startSpanId);
    const endSpan = spanMap.get(endSpanId);
    // DOM offsets index the text on screen. With safe text shown and differing
    // from the source there is no reliable map back to a source offset, so
    // range selection is off for that line; the word brush still maps words.
    const showsChangedText = (s: ScriptSpan | undefined) => !!s && showSafeText && getDisplayText(s) !== s.text;
    if (showsChangedText(startSpan) || showsChangedText(endSpan)) {
      setPendingSelection(null);
      setPopoverPos(null);
      return;
    }
    const startText = startSpan?.text ?? '';
    const endText = endSpan?.text ?? '';
    const startOffset = snapOffsetForServer(startText, range.startOffset, 'start');
    const endOffset = snapOffsetForServer(endText, range.endOffset, 'end');

    setPendingSelection({
      range: {
        start_span_id: startSpanId,
        start_offset: startOffset,
        end_span_id: endSpanId,
        end_offset: endOffset,
      },
      seen: data.spans,
    });

    selectedRangeRef.current = range;
    if (containerRef.current) setPopoverPos(popoverPlace(range, containerRef.current));
  };

  // The words move when the text column changes width, so measure them again.
  const popoverOpen = popoverPos !== null;
  useEffect(() => {
    const container = containerRef.current;
    if (!popoverOpen || !container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      const range = selectedRangeRef.current;
      if (range?.startContainer.isConnected) setPopoverPos(popoverPlace(range, container));
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [popoverOpen]);

  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      // A press on the popover is the start of its own click.
      if ((event.target as Element | null)?.closest?.('.selection-popover')) return;
      // Clear previous selection popover when starting a new selection
      setPendingSelection(null);
      setPopoverPos(null);
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, []);

  const batchHasRenderState = (batch: ScriptRenderBatch | undefined) => {
    if (!batch) return false;
    return batch.span_ids.some(spanId =>
      preparingSpanIds.has(spanId) || renderingSpanIds.has(spanId) || queuedSpanIds.has(spanId) || pendingSpanIds.has(spanId)
    );
  };

  const batchRenderClassName = (batch: ScriptRenderBatch) => {
    const isPreparing = batch.span_ids.some(spanId => preparingSpanIds.has(spanId));
    const isRendering = !isPreparing && batch.span_ids.some(spanId => renderingSpanIds.has(spanId));
    const isQueued = !isPreparing && !isRendering && batch.span_ids.some(spanId => queuedSpanIds.has(spanId));
    const isPending = !isPreparing && !isRendering && !isQueued && batch.span_ids.some(spanId => pendingSpanIds.has(spanId));

    return [
      'script-render-group',
      isPreparing ? 'is-preparing' : '',
      isRendering ? 'is-rendering' : '',
      isQueued ? 'is-queued' : '',
      isPending ? 'is-pending' : '',
    ].filter(Boolean).join(' ');
  };

  const renderSpan = (span: ScriptSpan, mode: 'book' | 'script' | 'stage' = 'book') => {
    const char = span.character_id ? charMap.get(span.character_id) : null;
    const batch = batchMap.get(span.id);
    const audioGroup = audioGroupMap.get(span.id);
    // A live-done span (finished THIS render, DB not yet refetched) must not
    // count as pending/queued: those classes sit later in ScriptView.css at
    // equal specificity, so they would visually override text-ready and
    // re-dim a just-finished span even while isReady is true.
    const isLiveDone = liveDoneSpanIds.has(span.id);
    const isPending = pendingSpanIds.has(span.id) && !isLiveDone;
    const isRendering = renderingSpanIds.has(span.id);
    const isQueued = queuedSpanIds.has(span.id) && !isLiveDone;
    const isPreparing = preparingSpanIds.has(span.id);
    const renderingTextProgress = isRendering
      ? getRenderingTextProgress(batch, span)
      : { litCount: 0, showCursor: false };
    const isPlaying = isPlayingSpan(span.id);
    const isReady = span.status === 'rendered' || !!(audioGroup && (audioGroup.status === 'rendered' || audioGroup.audio_file_path || audioGroup.asset_url)) || liveDoneSpanIds.has(span.id);
    const canPlay = span.status === 'rendered' || !!(audioGroup && (audioGroup.audio_file_path || audioGroup.asset_url));
    const displayText = getDisplayText(span);
    const batchStatus = batch ? batchEngineStatus(batch.span_ids) : { canGenerate: false, unavailableEngine: null as string | null };

    // Determine group number for this span (null = use fallback ordinal, undefined = suppress).
    const navIndex = keyboardNav ? navIndexBySpanId.get(span.id) : undefined;
    const itemProps = navIndex !== undefined ? roving.getItemProps(navIndex) : undefined;
    const cue = showAnnotations ? spanCue(span) : null;
    const useGroupMode = !!(groupNumberForSpan && groupNumberForSpan.size > 0);
    const groupNumber: number | null | undefined = useGroupMode
      ? (groupNumberForSpan!.has(span.id) ? groupNumberForSpan!.get(span.id) : undefined)
      : null;  // null = show fallback ordinal

    return (
      <ScriptSpanItem
        key={span.id}
        span={span}
        mode={mode}
        char={char}
        isPending={isPending}
        isRendering={isRendering}
        isQueued={isQueued}
        isPreparing={isPreparing}
        isPlaying={isPlaying}
        isReady={isReady}
        canPlay={canPlay}
        litCount={renderingTextProgress.litCount}
        showCursor={renderingTextProgress.showCursor}
        displayText={displayText}
        canGenerate={batchStatus.canGenerate ?? false}
        unavailableEngine={batchStatus.unavailableEngine}
        anyEnginesEnabled={anyEnginesEnabled}
        waitingReason={batchStatus.unavailableEngine
          ? firstStartReason(engines.find(e => e.engine_id === batchStatus.unavailableEngine))
          : anyEnginesEnabled ? null : firstStartReason(firstStartEngine(engines))}
        batchSpanIds={batch?.span_ids}
        showNumbers={showNumbers}
        groupNumber={groupNumber}
        fallbackNumber={span.order_index + 1}
        activeCharacterId={activeCharacterId}
        paintable={paintable}
        stageDirection={isStageDirection(span)}
        cueText={cue ? formatCueDisplay(cue) : ''}
        cueIgnored={cue ? cueIgnoredReason?.(span) ?? null : null}
        tabIndex={itemProps?.tabIndex}
        navIndex={navIndex}
        itemRef={itemProps?.ref}
        onSpanClick={routesPaint || onMatchVoice ? handleSpanClick : undefined}
        onOpenCue={onOpenCue}
        onAssign={onAssign}
        onPlaySpan={onPlaySpan}
        onGenerateBatch={onGenerateBatch}
      />
    );
  };

  const renderBook = () => {
    // data.paragraphs is typed as required, but a malformed/partial payload has crashed this
    // render before (F14) — guard defensively even though the type contract says it can't happen.
    if (!data?.paragraphs) return null;
    return data.paragraphs.map(para => {
      const nodes: React.ReactNode[] = [];
      let groupBatch: ScriptRenderBatch | null = null;
      let groupEntries: Array<{ span: ScriptSpan; index: number }> = [];

      const flushGroup = () => {
        if (!groupBatch || groupEntries.length === 0) return;

        nodes.push(
          <span
            key={`render-group-${groupBatch.id}-${para.id}-${groupEntries[0].index}`}
            className={batchRenderClassName(groupBatch)}
            data-testid={`script-render-group-${groupBatch.id}`}
          >
            {groupEntries.map(({ span, index }) => (
              <React.Fragment key={span.id}>
                {renderSpan(span)}
                {index < para.span_ids.length - 1 ? ' ' : null}
              </React.Fragment>
            ))}
          </span>
        );

        groupBatch = null;
        groupEntries = [];
      };

      para.span_ids.forEach((spanId, index) => {
        const span = spanMap.get(spanId);
        if (!span) return;

        const batch = batchMap.get(span.id);
        const shouldGroup = batchHasRenderState(batch);

        if (batch && shouldGroup) {
          if (groupBatch?.id !== batch.id) {
            flushGroup();
            groupBatch = batch;
          }
          groupEntries.push({ span, index });
          return;
        }

        flushGroup();
        nodes.push(
          <React.Fragment key={spanId}>
            {renderSpan(span)}
            {index < para.span_ids.length - 1 ? ' ' : null}
          </React.Fragment>
        );
      });

      flushGroup();

      return (
        <div
          key={para.id}
          data-para-id={para.id}
          className={`book-paragraph ${paintable ? 'is-paintable' : ''}`}
          onClick={(event) => {
             // If we have a selection, don't trigger whole-paragraph assignment
             const selection = window.getSelection();
             if (selection && !selection.isCollapsed) return;

             if (routesPaint) {
               // The margin around a paragraph paints it only with the paragraph brush.
               if (paintArmed && brushSize === 'paragraph' && para.span_ids.length > 0) {
                 onPaintTarget?.({ kind: 'spans', spanIds: para.span_ids, anchorSpanId: para.span_ids[0] }, anchorOf(event.currentTarget));
               }
               return;
             }
             if (activeCharacterId) {
               onAssign?.(para.span_ids);
             }
          }}
        >
          <div className="book-paragraph-gutter">
            {showAnnotations && (
              <AnnotationGutter
                glyphs={para.span_ids.flatMap(id => {
                  const span = spanMap.get(id);
                  return span ? castGlyphsForSpan(span, onOpenCue ? (spanId, event) => onOpenCue(spanId, anchorOf(event.currentTarget)) : undefined) : [];
                })}
              />
            )}
          </div>
          <div className="book-paragraph-text">
            {nodes}
          </div>
        </div>
      );
    });
  };

  const profileByName = useMemo(
    () => new Map(speakerProfiles.filter(p => !!p?.name).map(p => [p.name, p])),
    [speakerProfiles],
  );

  const resolveStageVariationLabel = (span: ScriptSpan): string | null => {
    if (!span.speaker_profile_name) return null;
    const profile = profileByName.get(span.speaker_profile_name) ?? null;
    const variant = getVariantDisplayName(profile ?? { name: span.speaker_profile_name, variant_name: null });
    if (profile?.is_default || !variant || variant.toLowerCase() === 'default') return null;
    return variant;
  };

  // Stage view: one row per voice heard in this chapter, narrator first, then
  // characters in order of first line, each with its saved sample.
  const stageVoices = useMemo(() => {
    if (viewMode !== 'stage' || !data?.spans) return [];
    const rows: { key: string; name: string; color?: string; voice: string | null }[] = [];
    const seen = new Set<string>();
    for (const span of data.spans) {
      if (isStageDirection(span)) continue;
      const char = span.character_id ? charMap.get(span.character_id) : null;
      if (span.character_id && !char) continue;
      const key = char ? char.id : 'narrator';
      if (seen.has(key)) continue;
      seen.add(key);
      const row = char
        ? { key, name: char.name, color: char.color, voice: char.speaker_profile_name || fallbackVoiceName || null }
        : { key, name: 'Narrator', voice: fallbackVoiceName || null };
      if (key === 'narrator') rows.unshift(row);
      else rows.push(row);
    }
    return rows;
  }, [viewMode, data?.spans, charMap, fallbackVoiceName]);

  const renderStageVoices = () => {
    if (stageVoices.length === 0) return null;
    return (
      <section className="stage-voices" aria-label="Voices in this chapter">
        <h2 className="stage-voices__caption">Voices in this chapter</h2>
        <ul className="stage-voices__list">
          {stageVoices.map((row) => {
            const sample = row.voice ? profileByName.get(row.voice)?.preview_url ?? null : null;
            const subtitle = [row.voice || 'Book default', sample ? null : 'No sample'].filter(Boolean).join(' · ');
            return (
              <li key={row.key} className="stage-voices__row" data-testid={`stage-voice-${row.key}`}>
                <span
                  className="stage-voices__dot"
                  aria-hidden="true"
                  style={row.color ? { background: row.color } : undefined}
                />
                <span className="stage-voices__text">
                  <span className="stage-voices__title">{row.name}</span>
                  <span className="stage-voices__subtitle">{subtitle}</span>
                </span>
                <VoicePreviewButton url={sample} name={row.name} />
              </li>
            );
          })}
        </ul>
      </section>
    );
  };

  const renderLineRows = (layout: 'script' | 'stage') => {
    // Same defensive guard as renderBook (F14) — data.spans is typed as required.
    if (!data?.spans) return null;
    let lastCharId: string | null | undefined = undefined;
    const isStageLayout = layout === 'stage';

    return data.spans.map(span => {
      const char = span.character_id ? charMap.get(span.character_id) : null;
      const lineIsPending = pendingSpanIds.has(span.id);
      const lineIsRendering = renderingSpanIds.has(span.id);
      const lineIsQueued = queuedSpanIds.has(span.id);
      // Preparing (engine/model loading) takes precedence over the other states —
      // script mode previously omitted it entirely, so a loading segment showed no
      // block/pulse even though preparingSpanIds was correct. Precedence mirrors
      // batchRenderClassName: preparing > rendering > queued > pending.
      const lineIsPreparing = preparingSpanIds.has(span.id);
      const stageDir = isStageDirection(span);
      const isFirstInRun = isStageLayout ? true : span.character_id !== lastCharId;
      lastCharId = span.character_id;

      const isNarrator = isStageLayout && !stageDir && !span.character_id;
      const isUnassigned = isStageLayout && !stageDir && Boolean(span.character_id) && !char;
      const variationLabel = isStageLayout && !stageDir ? resolveStageVariationLabel(span) : null;

      const stageSpeakerName = isNarrator
        ? 'NARRATOR:'
        : isUnassigned
          ? 'UNASSIGNED:'
          : char
            ? `${char.name.toUpperCase()}:`
            : '';

      return (
        <div
          key={span.id}
          className={`script-line ${isStageLayout ? 'script-line--stage' : ''} ${showAnnotations ? 'has-gutter' : ''} ${stageDir ? 'is-stage-direction' : ''} ${isNarrator ? 'is-narrator' : ''} ${isUnassigned ? 'is-unassigned' : ''} ${!isFirstInRun ? 'connected-top' : ''} ${lineIsPreparing ? 'is-preparing' : ''} ${lineIsRendering && !lineIsPreparing ? 'is-rendering' : ''} ${lineIsQueued && !lineIsPreparing && !lineIsRendering ? 'is-queued' : ''} ${lineIsPending && !lineIsPreparing && !lineIsRendering && !lineIsQueued ? 'is-pending' : ''}`}
          style={char ? ({ '--script-line-accent': char.color } as React.CSSProperties) : undefined}
        >
          {showAnnotations && (
            <AnnotationGutter
              glyphs={castGlyphsForSpan(span, onOpenCue ? (spanId, event) => onOpenCue(spanId, anchorOf(event.currentTarget)) : undefined)}
            />
          )}
          {isStageLayout ? (
            !stageDir && (
              <div className="script-line-speaker">
                <span className="script-line-speaker-name" style={char ? { color: char.color } : undefined}>
                  {stageSpeakerName}
                </span>
                {variationLabel && (
                  <span className="script-line-variation">{variationLabel}</span>
                )}
              </div>
            )
          ) : (
            <div className="script-line-speaker" style={char ? { color: char.color } : undefined}>
              {stageDir ? 'Stage' : isFirstInRun ? (char?.name || 'Narrator') : ''}
            </div>
          )}
          <div className="script-line-content">
            {renderSpan(span, isStageLayout ? 'stage' : 'book')}
          </div>
        </div>
      );
    });
  };

  return (
    <div
      className={[
        'script-view-container',
        surface === 'canvas' ? 'script-view-container--canvas' : 'glass-panel',
        (matchVoiceArmed || (altHeld && onMatchVoice)) ? 'is-matching-voice' : '',
      ].filter(Boolean).join(' ')}
      ref={containerRef}
      {...keptPress}
      onMouseUp={handleSelection}
      onKeyDown={(event) => {
        const index = navTargetIndex(event);
        if (index === null) return;
        roving.getItemProps(index).onKeyDown(event as React.KeyboardEvent<HTMLElement>);
      }}
      onFocus={(event) => {
        const index = navTargetIndex(event);
        if (index !== null) roving.getItemProps(index).onFocus();
      }}
    >
      {!hideToolbarControls && (
        <div className="script-view-toolbar">
          <div className="script-view-toggle-group">
            <button
              className={`script-view-toggle-btn ${viewMode === 'book' ? 'active' : ''}`}
              onClick={() => handleViewModeChange('book')}
            >
              <BookOpen size={16} style={{ display: 'inline', marginRight: '6px' }} />
              Book
            </button>
            <button
              className={`script-view-toggle-btn ${viewMode === 'script' ? 'active' : ''}`}
              onClick={() => handleViewModeChange('script')}
            >
              <AlignLeft size={16} style={{ display: 'inline', marginRight: '6px' }} />
              Script
            </button>
            <button
              className={`script-view-toggle-btn ${viewMode === 'stage' ? 'active' : ''}`}
              onClick={() => handleViewModeChange('stage')}
            >
              <AlignLeft size={16} style={{ display: 'inline', marginRight: '6px' }} />
              Stage
            </button>
          </div>


          <div className="script-view-toggle-actions">
            <button
              className={`script-view-pill-toggle ${showSafeText ? 'is-active' : ''}`}
              onClick={handleShowSafeTextChange}
              title="Toggle Safe Text"
              aria-pressed={showSafeText}
            >
              <Eye size={16} />
              <span>Safe</span>
            </button>
            <button
              className={`script-view-pill-toggle ${showNumbers ? 'is-active' : ''}`}
              onClick={handleShowNumbersChange}
              title="Toggle Segment Numbers"
              aria-pressed={showNumbers}
            >
              <Hash size={16} />
              <span>Numbers</span>
            </button>
          </div>
        </div>
      )}

      <div className="script-content-scroll" role={keyboardNav ? 'group' : undefined} aria-label={keyboardNav ? 'Chapter lines. Arrow keys move between lines; Enter paints the loaded brush.' : undefined}>
        {viewMode === 'stage' && showStageVoices && renderStageVoices()}
        {viewMode === 'book' ? renderBook() : renderLineRows(viewMode)}
      </div>

      {popoverPos && pendingSelection && (
        <div
          className="selection-popover fade-in"
          style={{
            position: 'absolute',
            top: popoverPos.top,
            left: popoverPos.left,
            transform: 'translateX(-50%)',
            zIndex: 'var(--z-overlay)',
          }}
        >
          {activeCharacterId && (
            <button
              className="btn-primary selection-assign-btn"
              onClick={(e) => {
                e.stopPropagation();
                if (activeCharacterId) {
                  onAssignRange?.({
                    ...pendingSelection.range,
                    character_id: activeCharacterId
                  }, pendingSelection.seen);
                }
                setPendingSelection(null);
                setPopoverPos(null);
                window.getSelection()?.removeAllRanges();
              }}
            >
              <UserPlus size={14} style={{ marginRight: '6px' }} />
              {activeCharacterId === 'CLEAR_ASSIGNMENT' ? 'Clear Assignment' : `Assign ${charMap.get(activeCharacterId)?.name || 'Character'}`}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
