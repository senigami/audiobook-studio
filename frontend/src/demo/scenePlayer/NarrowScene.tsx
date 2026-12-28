/**
 * The app has its own phone layout, without the controls the scenes point at.
 * On a narrow screen the scene therefore plays at desktop width inside a frame
 * that is scaled to fit, with the caption bar scaled back up to stay readable.
 */
import React, { useEffect, useRef, useState } from 'react';

export const SCENE_MIN_WIDTH = 900;

export const NarrowScene: React.FC<{ id: string; embed: boolean }> = ({ id, embed }) => {
  const [scale] = useState(() => window.innerWidth / SCENE_MIN_WIDTH);
  const frame = useRef<HTMLIFrameElement>(null);
  const [src] = useState(() => `${window.location.pathname}#/scene/${id}?embed=1&framed=${scale}`);
  // The demo strip above the frame, when there is one.
  const height = window.innerHeight - (embed ? 0 : 28);

  useEffect(() => {
    const forward = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.data?.type !== 'studio-scene') return;
      frame.current?.contentWindow?.postMessage(event.data, window.location.origin);
    };
    window.addEventListener('message', forward);
    return () => window.removeEventListener('message', forward);
  }, []);

  return (
    <iframe ref={frame} title="Scene" src={src} style={{
      display: 'block', border: 0, width: SCENE_MIN_WIDTH, height: height / scale,
      transform: `scale(${scale})`, transformOrigin: 'top left', marginBottom: height - height / scale,
    }} />
  );
};
