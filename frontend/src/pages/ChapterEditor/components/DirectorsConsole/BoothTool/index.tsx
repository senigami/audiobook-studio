import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Headphones, Pin, PinOff } from 'lucide-react';
import type { DirectorsTool } from '../types';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import type { ScriptSpan } from '@/types';
import { getSnapshot, loadAndPlay, play, seek, subscribe, usePlayerBus } from '@/store/playerBus';
import { withIdentityColors } from '@/utils/characterColors';
import { castGlyphsForSpan } from '@/pages/ChapterEditor/components/AnnotationGutter/castGlyphs';
import type { GutterGlyph } from '@/pages/ChapterEditor/components/AnnotationGutter';
import { isSpokenLine } from '@/pages/ChapterEditor/audiobookRendering';
import { InspectorContent, useWorkspaceStatus } from '../WorkspaceContext';
import { ChapterLines } from '../ChapterLines';
import { useChapterScript } from '../useChapterScript';
import { useChapterTiming } from '@/hooks/useChapterTiming';
import { useBoothPlayback } from './useBoothPlayback';
import { lineAtFraction, lineAudioFiles, lineShare } from '../lineAudio';
import { AnnotationsPanel } from './AnnotationsPanel';
import { useChapterNotes } from './useChapterNotes';
import { NotesMargin } from './NotesMargin';
import { useMarginRoom } from './useMarginRoom';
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
 * over them. Notes sit in the margin beside their lines; the inspector holds
 * session pins and the field a note is written in. F pins the current line and
 * N focuses its note.
 *
 * Zero-prop: the chapter comes from the /book/:bookId/chapter/:chapterId
 * route, like every workspace tool (#583).
 */
const BoothToolBody: React.FC = () => {
  const { bookId, chapters, characters: bookCharacters = [] } = useBookDataContext();
  const { chapterId: routeChapterId } = useParams<{ chapterId?: string }>();
  const resolvedChapterId = routeChapterId || null;
  const selectedChapter = useMemo(
    () => chapters.find((chapter) => chapter.id === resolvedChapterId) || null,
    [chapters, resolvedChapterId],
  );

  const { script, loading, waiting } = useChapterScript(resolvedChapterId);
  const characters = useMemo(() => withIdentityColors(bookCharacters), [bookCharacters]);
  const charById = useMemo(() => new Map(characters.map((char) => [char.id, char])), [characters]);

  const spokenLines = useMemo(() => (script?.spans ?? []).filter(isSpokenLine), [script]);
  const timedLines = useMemo(() => spokenLines.map((span) => ({ id: span.id, text_content: span.text })), [spokenLines]);
  const lineNumberById = useMemo(() => new Map(spokenLines.map((span, index) => [span.id, index + 1])), [spokenLines]);

  useWorkspaceStatus({ lines: script?.spans.length });

  const playerBus = usePlayerBus();
  const timing = useChapterTiming(
    selectedChapter?.audio_file_path && resolvedChapterId ? resolvedChapterId : '',
    bookId ?? '',
    selectedChapter?.audio_generated_at,
  );
  const { activeSegmentId: stitchedActiveId, playChapter, seekToSegment, } = useBoothPlayback({
    chapterId: resolvedChapterId,
    segments: timedLines,
    timing,
  });

  // The line the listener last picked. It stands in for the playing line
  // while nothing plays, so a note or pin still has a target.
  const [pickedId, setPickedId] = useState<string | null>(null);
  const queue = useMemo(() => {
    if (!script || script.chapter_id !== resolvedChapterId || !bookId || !resolvedChapterId) return [];
    return lineAudioFiles(spokenLines, bookId, resolvedChapterId);
  }, [script, spokenLines, bookId, resolvedChapterId]);
  const loadLine = useCallback((index: number, autoplay = true) => {
    const entry = queue[index];
    if (!entry) return;
    loadAndPlay({ scope: 'segment', title: selectedChapter?.title || 'Chapter', audioUrl: entry.url, autoplay,
      hasPrev: index > 0, hasNext: index < queue.length - 1,
      onPrev: () => loadLine(index - 1), onNext: () => loadLine(index + 1),
      onEnded: () => { if (index < queue.length - 1) loadLine(index + 1); },
    });
  }, [queue, selectedChapter?.title]);
  const segmentEntry = queue.find((entry) => entry.url === playerBus.audioUrl);
  const activeSegmentId = selectedChapter?.audio_file_path ? stitchedActiveId : segmentEntry
    ? lineAtFraction(segmentEntry, spokenLines, playerBus.duration ? playerBus.position / playerBus.duration : 0)
    : null;
  const currentId = activeSegmentId ?? pickedId;

  const flagged = useFlaggedSegments(resolvedChapterId || '');
  const chapterNotes = useChapterNotes(resolvedChapterId);
  const notedIds = useMemo(() => new Set(chapterNotes.notes.map((note) => note.segment_id)), [chapterNotes.notes]);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const selectedNote = chapterNotes.notes.find((note) => note.id === selectedNoteId) ?? null;
  const [failedNoteId, setFailedNoteId] = useState<string | null>(null);
  const [layout, setLayout] = useState<HTMLDivElement | null>(null);
  const beside = useMarginRoom(layout) && chapterNotes.notes.length > 0;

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
    setSelectedNoteId(null);
    setFailedNoteId(null);
  }, [resolvedChapterId]);

  // Entering Listen loads the chapter render ready to play, never playing:
  // audio starts only when the listener asks for it.
  const loadedChapterRef = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedChapter || !bookId) return;
    const audioFilePath = selectedChapter.audio_file_path;
    if (audioFilePath) {
      const audioUrl = `/api/projects/${bookId}/chapters/${selectedChapter.id}/assets/audio?filename=${encodeURIComponent(audioFilePath)}`;
      if (loadedChapterRef.current !== audioUrl) { loadedChapterRef.current = audioUrl; playChapter(audioUrl, selectedChapter.title, false); }
    } else if (queue.length && loadedChapterRef.current !== `${selectedChapter.id}:segments`) {
      loadedChapterRef.current = `${selectedChapter.id}:segments`;
      loadLine(0, false);
    }
  }, [selectedChapter?.id, selectedChapter?.audio_file_path, bookId, queue]);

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
    if (selectedChapter?.audio_file_path) {
      seekToSegment(spanId);
      play();
    } else {
      const index = queue.findIndex((entry) => entry.ids.includes(spanId));
      if (index >= 0) {
        const entry = queue[index];
        const fraction = lineShare(entry, spokenLines, spanId).start;
        if (entry.url !== playerBus.audioUrl) loadLine(index);
        else play();
        const snapshot = getSnapshot();
        if (snapshot.duration) seek(fraction * snapshot.duration);
        else if (fraction > 0) {
          const request = snapshot.requestId;
          const unsubscribe = subscribe(() => {
            const current = getSnapshot();
            if (current.requestId !== request) unsubscribe();
            else if (current.duration) { unsubscribe(); seek(fraction * current.duration); }
          });
        }
      }
    }
  }, [seekToSegment, selectedChapter?.audio_file_path, queue, loadLine, playerBus.audioUrl, playerBus.duration, spokenLines]);

  const selectNote = useCallback((note: { id: string; segment_id: string | null }) => {
    setSelectedNoteId(note.id);
    if (!note.segment_id || !lineNumberById.has(note.segment_id)) return;
    // Beside the text the sentence comes into view; under it, the view stays
    // on the note so its actions are not scrolled away.
    if (beside) lineEls.current[note.segment_id]?.scrollIntoView?.({ block: 'nearest' });
    else followPausedUntil.current = Date.now() + FOLLOW_PAUSE_MS;
    jumpTo(note.segment_id);
  }, [beside, jumpTo, lineNumberById]);

  const anchorFor = useCallback((segmentId: string) => {
    const line = lineEls.current[segmentId];
    return line?.querySelector('.chapter-lines__text') ?? line ?? null;
  }, []);

  const noteAction = async (noteId: string, action: (id: string) => Promise<boolean>) => {
    setFailedNoteId(null);
    if (!(await action(noteId))) setFailedNoteId(noteId);
  };

  const pinCurrent = useCallback(() => {
    if (!resolvedChapterId || !currentId || !lineNumberById.has(currentId)) return;
    toggleFlag(resolvedChapterId, currentId);
  }, [resolvedChapterId, currentId, lineNumberById]);

  // F pins the playing line (or the picked one while paused).
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      if (event.key === 'Escape') setSelectedNoteId(null);
      if (event.key.toLowerCase() === 'f') { event.preventDefault(); pinCurrent(); }
      if (event.key.toLowerCase() === 'n' && currentId) { event.preventDefault(); document.getElementById('listen-note-field')?.focus(); }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pinCurrent, currentId]);

  const speakerOf = (span: ScriptSpan | null) => {
    if (!span) return '';
    return span.character_id ? charById.get(span.character_id)?.name ?? 'Character' : 'Narrator';
  };

  const glyphsFor = useCallback((span: ScriptSpan): GutterGlyph[] => {
    const glyphs = castGlyphsForSpan(span);
    const number = lineNumberById.get(span.id);
    if (notedIds.has(span.id)) {
      const first = chapterNotes.notes.find((note) => note.segment_id === span.id)!;
      glyphs.push({ segmentId: span.id, kind: 'note', label: `Note on line ${number ?? ''}`.trim(), onClick: () => selectNote(first) });
    }
    if (flagged.has(span.id)) {
      glyphs.push({ segmentId: span.id, kind: 'pin', label: `Pinned line ${number ?? ''}`.trim(), onClick: () => jumpTo(span.id) });
    }
    return glyphs;
  }, [chapterNotes.notes, flagged, jumpTo, lineNumberById, notedIds, selectNote]);

  const hasAudio = Boolean(selectedChapter?.audio_file_path || queue.length);
  const currentNumber = currentId ? lineNumberById.get(currentId) : undefined;
  const pinnedLines = spokenLines.filter((span) => flagged.has(span.id));
  const currentPinned = currentId ? flagged.has(currentId) : false;

  return (
    <div className={beside ? 'listen-tool listen-tool--margin' : 'listen-tool'} data-testid="booth-tool" ref={setLayout}>
      {waiting && !script ? (
        <p className="listen-tool__empty" role="status">Waiting for Studio. The chapter shows once it answers.</p>
      ) : loading && !script ? (
        <p className="listen-tool__empty">Loading the chapter…</p>
      ) : !script || script.spans.length === 0 ? (
        <p className="listen-tool__empty">This chapter has no text yet.</p>
      ) : (
        <div className="listen-tool__text">
          <ChapterLines
            script={script}
            characters={characters}
            label="Chapter text. Arrow keys move between lines; Enter jumps the audio there."
            isNavigable={isSpokenLine}
            onActivate={(span) => jumpTo(span.id)}
            activeSpanId={currentId}
            glyphsFor={glyphsFor}
            lineLabel={(span) => `Line ${lineNumberById.get(span.id) ?? ''}, ${speakerOf(span)}: ${excerpt(span.text)}${notedIds.has(span.id) ? ', has a note' : ''}`}
            lineClassName={(span) => {
              if (selectedNote?.segment_id === span.id) return 'chapter-lines__line--noted chapter-lines__line--chosen';
              return notedIds.has(span.id) ? 'chapter-lines__line--noted' : '';
            }}
            registerLine={registerLine}
            testId="review-text-view"
          />
        </div>
      )}

      {script && script.spans.length > 0 ? (
        <NotesMargin
          notes={chapterNotes.notes}
          lineNumberById={lineNumberById}
          beside={beside}
          container={layout}
          anchorFor={anchorFor}
          selectedId={selectedNoteId}
          error={failedNoteId && chapterNotes.error ? { noteId: failedNoteId, message: chapterNotes.error } : null}
          onSelect={selectNote}
          onRerender={(id) => noteAction(id, chapterNotes.rerenderNote)}
          onDone={(id) => {
            const number = lineNumberById.get(chapterNotes.notes.find((note) => note.id === id)?.segment_id ?? '');
            chapterNotes.doneNote(id, number ? `Removed the note on line ${number}` : 'Removed the note');
          }}
        />
      ) : null}

      <div className="sr-only" role="status" aria-live="polite">{announcement}</div>

      <InspectorContent>
        <div className="listen-inspector" data-testid="listen-inspector">
          {!hasAudio && <p className="listen-inspector__hint">Nothing to play yet. Render this chapter to listen.</p>}
          <h2 className="workspace-inspector__caption">Pins and notes</h2>
          <p className="listen-inspector__hint">Press F to pin the playing line, N to add a note.</p>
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

          <AnnotationsPanel
            error={failedNoteId ? null : chapterNotes.error}
            onAddNote={(segmentId, text, position) => {
              setFailedNoteId(null);
              return chapterNotes.addNote(segmentId, text, position);
            }}
            currentPosition={selectedChapter?.audio_file_path && playerBus.duration ? playerBus.position : null}
            activeSegmentId={currentNumber ? currentId : null}
            lineNumberById={lineNumberById}
            pinnedRows={<>{pinnedLines.map((span) => (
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
              ))}</>}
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
