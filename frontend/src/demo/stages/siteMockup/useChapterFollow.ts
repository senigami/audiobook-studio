import { useRef, useEffect, useState } from 'react';
import { activeChunkIdAt } from './sharedData';
import type { SegmentWindow } from './sharedData';

/** Minimal shape of the playback track this hook reads. */
export interface FollowTrackLike {
  trackName: string;
  currentTime: number;
  scope: string;
}

/**
 * Drives follow-the-playback for a scrollable transcript. Returns a ref to put on
 * the scroll container, the active segment id, whether following is engaged/active,
 * and a `resume()` to re-engage after a manual scroll. Segments in the container
 * must carry `data-chunk-id={id}` matching the timeline ids.
 */
export function useChapterFollow(opts: {
  activeTrack: FollowTrackLike | null | undefined;
  matchTrackName: string;
  timeline: SegmentWindow[];
}) {
  const { activeTrack, matchTrackName, timeline } = opts;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [isFollowing, setIsFollowing] = useState(true);
  const lastActiveIdRef = useRef<string | null>(null);

  const reduceMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const followEngaged =
    !!activeTrack && activeTrack.scope === 'chapter' && activeTrack.trackName === matchTrackName;
  const activeChunkId = followEngaged ? activeChunkIdAt(timeline, activeTrack!.currentTime) : null;

  // Scroll the active segment into the upper third — only when it CHANGES, so the
  // 10Hz playback tick doesn't restart the smooth animation every frame.
  useEffect(() => {
    if (!followEngaged || !isFollowing || !activeChunkId) return;
    if (activeChunkId === lastActiveIdRef.current) return;
    lastActiveIdRef.current = activeChunkId;
    const container = scrollRef.current;
    const el = container?.querySelector<HTMLElement>(`[data-chunk-id="${activeChunkId}"]`);
    if (!container || !el) return;
    // Rect-based geometry (not el.offsetTop): segment spans may sit inside a
    // position:relative wrapper that would otherwise be the offsetParent and
    // yield ≈0. getBoundingClientRect is immune to wrapper nesting and gives the
    // full box of a segment that wraps multiple lines.
    const elRect = el.getBoundingClientRect();
    const cRect = container.getBoundingClientRect();
    const elTop = elRect.top - cRect.top + container.scrollTop;
    // Encapsulate the segment: center its box in the viewport so the reading
    // center tracks the segment exactly, whatever its length. Tall segments clamp.
    const target = Math.max(0, elTop + elRect.height / 2 - container.clientHeight / 2);
    container.scrollTo({ top: target, behavior: reduceMotion ? 'auto' : 'smooth' });
  }, [activeChunkId, followEngaged, isFollowing, reduceMotion]);

  // A genuine user gesture pauses following indefinitely. We listen for intent
  // (wheel/touch/keys) NOT the scroll event, which our own auto-scroll fires.
  useEffect(() => {
    const c = scrollRef.current;
    if (!c) return;
    const pause = () => setIsFollowing(false);
    c.addEventListener('wheel', pause, { passive: true });
    c.addEventListener('touchmove', pause, { passive: true });
    const onKey = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) pause();
    };
    c.addEventListener('keydown', onKey);
    return () => {
      c.removeEventListener('wheel', pause);
      c.removeEventListener('touchmove', pause);
      c.removeEventListener('keydown', onKey);
    };
  }, []);

  // Re-engage on a fresh play-through (currentTime resets to 0); reset on teardown.
  useEffect(() => {
    if (followEngaged) {
      if (activeTrack && activeTrack.currentTime === 0) {
        setIsFollowing(true);
        lastActiveIdRef.current = null;
      }
    } else {
      lastActiveIdRef.current = null;
    }
  }, [activeTrack?.trackName, activeTrack?.currentTime, followEngaged]);

  const resume = () => {
    setIsFollowing(true);
    lastActiveIdRef.current = null;
  };

  return { scrollRef, activeChunkId, followEngaged, isFollowing, resume };
}
