import { useMemo } from 'react';
import { usePlayerBus, loadAndPlay, play, pause, seek } from '@/store/playerBus';

/** A line that has audio in the chapter render, in reading order. */
export interface TimedLine {
  id: string;
  text_content?: string | null;
}

/**
 * Maps the chapter render's playhead onto its lines by each line's share of
 * the spoken text. Callers pass only spoken lines: a stage direction has no
 * audio, so counting it would push every later line out of step and let the
 * playhead stop on text that is never heard.
 */
export interface UseBoothPlaybackOptions {
  chapterId: string | null;
  segments: TimedLine[];
}

export function useBoothPlayback({
  chapterId,
  segments,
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

    const totalChars = segments.reduce((sum, seg) => sum + (seg.text_content?.length || 0), 0);
    if (totalChars === 0) {
      return segments.map((seg) => ({
        id: seg.id,
        startPct: 0,
        endPct: 1,
      }));
    }

    let currentChars = 0;
    return segments.map((seg) => {
      const charCount = seg.text_content?.length || 0;
      const startPct = currentChars / totalChars;
      currentChars += charCount;
      const endPct = currentChars / totalChars;
      return {
        id: seg.id,
        startPct,
        endPct,
      };
    });
  }, [segments]);

  const activeSegmentId = useMemo(() => {
    if (!isCurrentChapterPlaying || !playerBus.duration || segmentTimeRanges.length === 0) {
      return null;
    }
    const currentPct = playerBus.position / playerBus.duration;
    const match = segmentTimeRanges.find(
      (range) => currentPct >= range.startPct && (currentPct < range.endPct || (currentPct === 1 && range.endPct === 1))
    );
    return match ? match.id : segmentTimeRanges[0].id;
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
