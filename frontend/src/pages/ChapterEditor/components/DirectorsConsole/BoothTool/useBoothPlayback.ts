import { useMemo } from 'react';
import { usePlayerBus, loadAndPlay, play, pause, seek } from '@/store/playerBus';
import type { UseChapterTimingResult } from '@/hooks/useChapterTiming';

/** A line that has audio in the chapter render, in reading order. */
export interface TimedLine {
  id: string;
  text_content?: string | null;
}

/** A player can land a hair before the spot it was sent to. */
const SEEK_ROUNDING_S = 0.02;

interface LineRange {
  id: string;
  startPct: number;
  endPct: number;
}

/** Splits one stretch of audio between its lines by their share of the letters. */
function shareByLetters(lines: TimedLine[], startPct: number, endPct: number): LineRange[] {
  const total = lines.reduce((sum, line) => sum + (line.text_content?.length || 0), 0);
  if (total === 0) return lines.map((line) => ({ id: line.id, startPct, endPct }));
  let letters = 0;
  const at = (count: number) => startPct + (endPct - startPct) * (count / total);
  return lines.map((line) => {
    const from = at(letters);
    letters += line.text_content?.length || 0;
    return { id: line.id, startPct: from, endPct: at(letters) };
  });
}

/**
 * Line ranges from the times saved with the render. Lines rendered together
 * share one saved stretch, so only those are split by letters. A line the
 * render doesn't know gets an empty range where it would be read.
 */
function rangesFromTiming(lines: TimedLine[], timing: UseChapterTimingResult): LineRange[] | null {
  if (timing.audioDurationMs <= 0) return null;
  const byId = new Map(lines.map((line) => [line.id, line]));
  const timed = new Map<string, LineRange>();
  for (const group of timing.groups) {
    const groupLines = group.segment_ids.flatMap((id) => byId.get(id) ?? []);
    shareByLetters(groupLines, group.start_ms / timing.audioDurationMs, group.end_ms / timing.audioDurationMs)
      .forEach((range) => timed.set(range.id, range));
  }
  if (timed.size === 0) return null;
  let lastEnd = 0;
  return lines.map((line) => {
    const range = timed.get(line.id) ?? { id: line.id, startPct: lastEnd, endPct: lastEnd };
    lastEnd = range.endPct;
    return range;
  });
}

/**
 * Maps the chapter render's playhead onto its lines, from the times saved
 * with the render when there are any, else by each line's share of the
 * spoken text. Callers pass only spoken lines: a stage direction has no
 * audio, so counting it would push every later line out of step and let the
 * playhead stop on text that is never heard.
 */
export interface UseBoothPlaybackOptions {
  chapterId: string | null;
  segments: TimedLine[];
  timing?: UseChapterTimingResult | null;
}

export function useBoothPlayback({
  chapterId,
  segments,
  timing = null,
}: UseBoothPlaybackOptions) {
  const playerBus = usePlayerBus();

  const isCurrentChapterPlaying = useMemo(() => {
    if (!chapterId || !playerBus.audioUrl) return false;
    return (
      playerBus.scope === 'chapter' &&
      playerBus.audioUrl.includes(`/chapters/${chapterId}/`)
    );
  }, [chapterId, playerBus.scope, playerBus.audioUrl]);

  const segmentTimeRanges = useMemo(() => {
    if (!segments || segments.length === 0) return [];

    return (timing && rangesFromTiming(segments, timing)) ?? shareByLetters(segments, 0, 1);
  }, [segments, timing]);

  const activeSegmentId = useMemo(() => {
    if (!isCurrentChapterPlaying || !playerBus.duration || segmentTimeRanges.length === 0) {
      return null;
    }
    const currentPct = Math.min(1, (playerBus.position + SEEK_ROUNDING_S) / playerBus.duration);
    const match = segmentTimeRanges.find(
      (range) => currentPct >= range.startPct && (currentPct < range.endPct || (currentPct === 1 && range.endPct === 1))
    );
    // Between lines the listener hears (a line deleted since the render), stay on the last one.
    const started = segmentTimeRanges.filter((range) => range.startPct <= currentPct && range.endPct > range.startPct);
    return (match ?? started.at(-1) ?? segmentTimeRanges[0]).id;
  }, [isCurrentChapterPlaying, playerBus.position, playerBus.duration, segmentTimeRanges]);

  /**
   * Load a chapter render onto the player bus. The player is scope-agnostic
   * (audio-player.md 1.6.0) — there is no segment/chapter toggle to register.
   *
   * `autoplay` defaults to `true` for callers that explicitly ask for
   * play-immediately behavior, but Booth's own mode-entry effect always
   * passes `false` — entering the mode must load the track ready-to-play
   * (paused), never start it on its own.
   */
  const playChapter = (audioUrl: string, title: string, autoplay: boolean = true) => {
    loadAndPlay({
      scope: 'chapter',
      title,
      audioUrl,
      autoplay,
    });
  };

  const seekToSegment = (segmentId: string) => {
    if (!playerBus.duration || segmentTimeRanges.length === 0) return;
    const match = segmentTimeRanges.find((range) => range.id === segmentId);
    if (match) {
      const targetTime = match.startPct * playerBus.duration;
      seek(targetTime);
    }
  };

  const togglePlayPause = () => {
    if (isCurrentChapterPlaying) {
      if (playerBus.playing) {
        pause();
      } else {
        play();
      }
    }
  };

  const seekBy = (seconds: number) => {
    if (playerBus.duration) {
      const newPos = Math.max(0, Math.min(playerBus.position + seconds, playerBus.duration));
      seek(newPos);
    }
  };

  return {
    activeSegmentId,
    isPlaying: isCurrentChapterPlaying && playerBus.playing,
    isPaused: isCurrentChapterPlaying && !playerBus.playing,
    position: playerBus.position,
    duration: playerBus.duration,
    audioUrl: playerBus.audioUrl,
    playChapter,
    seekToSegment,
    togglePlayPause,
    seekBy,
    isCurrentChapterPlaying,
  };
}
