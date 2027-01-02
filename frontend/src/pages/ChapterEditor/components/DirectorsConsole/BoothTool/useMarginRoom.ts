import { useLayoutEffect, useState } from 'react';

/** The narrowest canvas that still leaves a readable text column beside the note cards. */
const ROOM_FOR_MARGIN = 720;

/** Whether the canvas around `element` has room for a margin of notes. */
export function useMarginRoom(element: HTMLElement | null): boolean {
  const [room, setRoom] = useState(false);
  useLayoutEffect(() => {
    const canvas = element?.closest('.workspace-canvas');
    if (!canvas) return;
    const measure = () => setRoom(canvas.clientWidth >= ROOM_FOR_MARGIN);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [element]);
  return room;
}
