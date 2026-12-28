import React, { useEffect, useRef, useState } from 'react';
import { sceneBase } from '@/help/sceneBase';

const shownTheme = () => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

export const SceneFigure: React.FC<{ id: string; title: string }> = ({ id, title }) => {
  const frame = useRef<HTMLIFrameElement>(null);
  // Fixed for the life of the frame: a new address would restart the scene.
  const [src] = useState(() => `${sceneBase}#/scene/${id}?embed=1&theme=${shownTheme()}`);

  const sendTheme = () => frame.current?.contentWindow?.postMessage(
    { type: 'studio-scene', theme: shownTheme() }, window.location.origin,
  );

  useEffect(() => {
    const watch = new MutationObserver(sendTheme);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => watch.disconnect();
  }, []);

  return (
    <figure className="help-scene">
      <iframe ref={frame} title={title} src={src} loading="lazy" onLoad={sendTheme} />
    </figure>
  );
};
