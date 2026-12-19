import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Headphones, Pause, Pin, PinOff, Play, RotateCcw } from 'lucide-react';
import type { DirectorsTool } from '../types';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import { api } from '@/api';
import type { ScriptSpan } from '@/types';
import { pause, play, setPlaybackRate, usePlayerBus } from '@/store/playerBus';
import { PLAYBACK_RATES, formatPlaybackRate } from '@/utils/playbackRatePreference';
import { withIdentityColors } from '@/utils/characterColors';
import { useAnnotations } from '@/store/annotations';
import { castGlyphsForSpan } from '@/pages/ChapterEditor/components/AnnotationGutter/castGlyphs';
import type { GutterGlyph } from '@/pages/ChapterEditor/components/AnnotationGutter';
import { isSpokenLine } from '@/pages/ChapterEditor/audiobookRendering';
import { InspectorContent, useWorkspaceStatus } from '../WorkspaceContext';
import { ChapterLines } from '../ChapterLines';
import { useChapterScript } from '../useChapterScript';
import { SegmentedControl } from '../CastTool/SegmentedControl';
import { useBoothPlayback } from './useBoothPlayback';
import { AnnotationsPanel } from './AnnotationsPanel';
import { clearFlagsForChapter, toggleFlag, useFlaggedSegments } from './LineFlags';

function excerpt(text: string, words = 8): string {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  return parts.length > words ? `${parts.slice(0, words).join(' ')}…` : parts.join(' ');
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

const FOLLOW_PAUSE_MS = 4000;

/**
 * Listen mode: the chapter reads as text in the canvas and the line being
 * heard lights up in place. Clicking a line (or Enter on it) jumps the
 * render there. Only spoken lines take part: stage directions and other
 * lines the audiobook never reads have no audio, so the playhead passes
 * over them. The inspector holds what is playing, the speed, the session's
 * pins (F pins the playing line) and the notes.
 *
 * Zero-prop: the chapter comes from the route's ?chapter= param, like every
 * workspace tool.
 */
const BoothToolBody: React.FC = () => {
  const { bookId, chapters, characters: bookCharacters = [] } = useBookDataContext();
  const [searchParams] = useSearchParams();
  const resolvedChapterId = searchParams.get('chapter') || chapters[0]?.id || null;
  const selectedChapter = useMemo(
    () => chapters.find((chapter) => chapter.id === resolvedChapterId) || null,
    [chapters, resolvedChapterId],
  );

  const { script, loading } = useChapterScript(resolvedChapterId);
  const characters = useMemo(() => withIdentityColors(bookCharacters), [bookCharacters]);
  const charById = useMemo(() => new Map(characters.map((char) => [char.id, char])), [characters]);

  const spokenLines = useMemo(() => (script?.spans ?? []).filter(isSpokenLine), [script]);
  const timedLines = useMemo(() => spokenLines.map((span) => ({ id: span.id, text_content: span.text })), [spokenLines]);
  const lineNumberById = useMemo(() => new Map(spokenLines.map((span, index) => [span.id, index + 1])), [spokenLines]);

  useWorkspaceStatus({ lines: script?.spans.length });

  const playerBus = usePlayerBus();
  const { activeSegmentId, playChapter, seekToSegment, audioUrl: loadedAudioUrl, isCurrentChapterPlaying } = useBoothPlayback({
    chapterId: resolvedChapterId,
    segments: timedLines,
  });

  // The line the listener last picked. It stands in for the playing line
  // while nothing plays, so a note or pin still has a target.
  const [pickedId, setPickedId] = useState<string | null>(null);
  const currentId = activeSegmentId ?? pickedId;
  const currentSpan = currentId ? script?.spans.find((span) => span.id === currentId) ?? null : null;

  const flagged = useFlaggedSegments(resolvedChapterId || '');
  const annotations = useAnnotations(resolvedChapterId || '');
  const notedIds = useMemo(() => new Set(annotations.map((anno) => anno.segmentId)), [annotations]);

  const [isReRendering, setIsReRendering] = useState(false);
  const [reRenderError, setReRenderError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const lastAnnouncedRef = useRef<string | null>(null);

  // Pins last for the session, but belong to one chapter: moving to another
  // chapter clears the one being left.
  const previousChapterRef = useRef<string | null>(resolvedChapterId);
  useEffect(() => {
    const previous = previousChapterRef.current;
    if (previous && previous !== resolvedChapterId) clearFlagsForChapter(previous);
    previousChapterRef.current = resolvedChapterId;
    setPickedId(null);
  }, [resolvedChapterId]);

  // Entering Listen loads the chapter render ready to play, never playing:
  // audio starts only when the listener asks for it.
  useEffect(() => {
    if (!selectedChapter || !bookId) return;
    const audioFilePath = selectedChapter.audio_file_path;
    if (!audioFilePath) return;
    const audioUrl = `/api/projects/${bookId}/chapters/${selectedChapter.id}/assets/audio?filename=${encodeURIComponent(audioFilePath)}`;
    if (loadedAudioUrl === audioUrl) return;
    playChapter(audioUrl, selectedChapter.title, /* autoplay */ false);
    // Re-run only when the chapter itself changes.
  }, [selectedChapter?.id, bookId]);

  // Follow the playing line, but leave the listener alone for a moment after
  // they scroll by hand.
  const lineEls = useRef<Record<string, HTMLElement | null>>({});
  const registerLine = useCallback((id: string, el: HTMLElement | null) => {
    lineEls.current[id] = el;
  }, []);
  const followPausedUntil = useRef(0);
  useEffect(() => {
    const pauseFollow = () => {
      followPausedUntil.current = Date.now() + FOLLOW_PAUSE_MS;
    };
    window.addEventListener('wheel', pauseFollow, { passive: true });
    window.addEventListener('touchmove', pauseFollow, { passive: true });
    return () => {
      window.removeEventListener('wheel', pauseFollow);
      window.removeEventListener('touchmove', pauseFollow);
    };
  }, []);
  useEffect(() => {
    if (!activeSegmentId || Date.now() < followPausedUntil.current) return;
    lineEls.current[activeSegmentId]?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }, [activeSegmentId]);

  // Announce line changes politely, once per line, never per playback tick.
  useEffect(() => {
    if (!activeSegmentId || lastAnnouncedRef.current === activeSegmentId) return;
    lastAnnouncedRef.current = activeSegmentId;
    const number = lineNumberById.get(activeSegmentId);
    if (number) setAnnouncement(`Line ${number} of ${spokenLines.length}`);
  }, [activeSegmentId, lineNumberById, spokenLines.length]);

  const jumpTo = useCallback((spanId: string) => {
    setPickedId(spanId);
    seekToSegment(spanId);
  }, [seekToSegment]);

  const pinCurrent = useCallback(() => {
    if (!resolvedChapterId || !currentId || !lineNumberById.has(currentId)) return;
    toggleFlag(resolvedChapterId, currentId);
  }, [resolvedChapterId, currentId, lineNumberById]);

  // F pins the playing line (or the picked one while paused).
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key !== 'f' && event.key !== 'F') return;
      if (isTypingTarget(event.target)) return;
      event.preventDefault();
      pinCurrent();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pinCurrent]);

  const handleReRender = async () => {
    if (!currentId) return;
    setIsReRendering(true);
    setReRenderError(null);
    try {
      await api.generateSegments([currentId]);
    } catch (error) {
      console.error('Failed to re-render line', error);
      setReRenderError('Re-render failed. Try again.');
    } finally {
      setIsReRendering(false);
    }
  };

  const speakerOf = (span: ScriptSpan | null) => {
    if (!span) return '';
    return span.character_id ? charById.get(span.character_id)?.name ?? 'Character' : 'Narrator';
  };

  const glyphsFor = useCallback((span: ScriptSpan): GutterGlyph[] => {
    const glyphs = castGlyphsForSpan(span);
    const number = lineNumberById.get(span.id);
    if (notedIds.has(span.id)) {
      glyphs.push({ segmentId: span.id, kind: 'note', label: `Note on line ${number ?? ''}`.trim(), onClick: () => jumpTo(span.id) });
    }
    if (flagged.has(span.id)) {
      glyphs.push({ segmentId: span.id, kind: 'pin', label: `Pinned line ${number ?? ''}`.trim(), onClick: () => jumpTo(span.id) });
    }
    return glyphs;
  }, [flagged, jumpTo, lineNumberById, notedIds]);

  const hasAudio = Boolean(selectedChapter?.audio_file_path);
  const isPlaying = isCurrentChapterPlaying && playerBus.playing;
  const currentNumber = currentId ? lineNumberById.get(currentId) : undefined;
  const pinnedLines = spokenLines.filter((span) => flagged.has(span.id));
  const currentPinned = currentId ? flagged.has(currentId) : false;

  return (
    <div className="listen-tool" data-testid="booth-tool">
      {loading && !script ? (
        <p className="listen-tool__empty">Loading the chapter…</p>
      ) : !script || script.spans.length === 0 ? (
        <p className="listen-tool__empty">This chapter has no text yet.</p>
      ) : (
        <ChapterLines
          script={script}
          characters={characters}
          label="Chapter text. Arrow keys move between lines; Enter jumps the audio there."
          isNavigable={isSpokenLine}
          onActivate={(span) => jumpTo(span.id)}
          activeSpanId={currentId}
          glyphsFor={glyphsFor}
          lineLabel={(span) => `Line ${lineNumberById.get(span.id) ?? ''}, ${speakerOf(span)}: ${excerpt(span.text)}`}
          registerLine={registerLine}
          testId="review-text-view"
        />
      )}

      <div className="sr-only" role="status" aria-live="polite">{announcement}</div>

      <InspectorContent>
        <div className="listen-inspector" data-testid="listen-inspector">
          <h3 className="workspace-inspector__caption">Now playing</h3>
          <div className="listen-now" data-testid="now-playing">
            <button
              type="button"
              className="listen-now__play"
              onClick={() => (isPlaying ? pause() : play())}
              disabled={!hasAudio || !isCurrentChapterPlaying}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              title={hasAudio ? undefined : 'No rendered audio yet'}
            >
              {isPlaying ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
            </button>
            <div className="listen-now__text">
              <span className="listen-now__title">
                {currentNumber ? `Line ${currentNumber} of ${spokenLines.length} · ${speakerOf(currentSpan)}` : 'No line selected'}
              </span>
              {currentSpan && <span className="listen-now__subtitle">{excerpt(currentSpan.text)}</span>}
            </div>
          </div>
          <p className="listen-inspector__hint">
            {hasAudio
              ? 'The current line lights up in the text. Click any line to jump there.'
              : 'This chapter has no audio yet. Render it to listen; lines still take notes and pins.'}
          </p>
          {currentId && hasAudio && (
            <button type="button" className="inspector-btn inspector-btn--plain" onClick={() => void handleReRender()} disabled={isReRendering}>
              <RotateCcw size={13} aria-hidden="true" />
              {isReRendering ? 'Re-rendering…' : 'Re-render this line'}
            </button>
          )}
          {reRenderError && <p className="listen-inspector__error" role="alert">{reRenderError}</p>}

          <h3 className="workspace-inspector__caption">Speed</h3>
          <SegmentedControl<string>
            label="Playback speed"
            testId="playback-speed"
            fill
            value={String(playerBus.playbackRate ?? 1)}
            onChange={(value) => setPlaybackRate(Number(value))}
            options={PLAYBACK_RATES.map((rate) => ({ value: String(rate), label: formatPlaybackRate(rate) }))}
          />

          <h3 className="workspace-inspector__caption">Pins{pinnedLines.length > 0 ? ` · ${pinnedLines.length}` : ''}</h3>
          {pinnedLines.length > 0 && (
            <ul className="listen-list" data-testid="pin-list">
              {pinnedLines.map((span) => (
                <li key={span.id} className="listen-list__row">
                  <button type="button" className="listen-list__main" onClick={() => jumpTo(span.id)}>
                    <span className="listen-list__title">Line {lineNumberById.get(span.id)} · {speakerOf(span)}</span>
                    <span className="listen-list__subtitle">{excerpt(span.text)}</span>
                  </button>
                  <button
                    type="button"
                    className="listen-list__trailing-btn"
                    onClick={() => resolvedChapterId && toggleFlag(resolvedChapterId, span.id)}
                    aria-label={`Remove pin from line ${lineNumberById.get(span.id)}`}
                    title="Remove pin"
                  >
                    <PinOff size={13} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            className="inspector-btn inspector-btn--plain"
            onClick={pinCurrent}
            disabled={!currentNumber}
            aria-keyshortcuts="F"
            data-testid="pin-line"
          >
            <Pin size={13} aria-hidden="true" />
            {currentPinned ? 'Unpin this line' : 'Pin this line'}
            <kbd className="listen-inspector__key">F</kbd>
          </button>
          <p className="listen-inspector__hint">Pins last until you reload the page.</p>

          <AnnotationsPanel
            chapterId={resolvedChapterId}
            activeSegmentId={currentNumber ? currentId : null}
            onSeekToSegment={jumpTo}
            lineNumberById={lineNumberById}
          />
        </div>
      </InspectorContent>
    </div>
  );
};

export const BoothTool: DirectorsTool = {
  id: 'booth',
  label: 'Listen',
  icon: Headphones,
  component: BoothToolBody,
  demoPlaceholder: false,
};
