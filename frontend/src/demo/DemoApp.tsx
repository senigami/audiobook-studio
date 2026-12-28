/**
 * DemoApp: the real app on sample data.
 *
 *   #/            the app
 *   #/scene/<id>  one self-playing scene
 *   #/stage/<id>, #/stages, #/styleguide   internal pages, full build only
 *
 * The hash is read once: the app runs in a MemoryRouter, so the bundle works
 * from any folder. ?embed=1 hides the demo's own strip.
 */

import React, { Suspense, useEffect, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import App from '@/app/App';
import { demoStages, demoTimeline, StageIndex, StyleguidePage } from '@/demo/demoExtras';
import { DemoStage } from './DemoStage';
import { NarrowScene, SCENE_MIN_WIDTH } from './scenePlayer/NarrowScene';
import { ScenePlayer } from './scenePlayer/ScenePlayer';
import { parseHash } from './route';
import { scenes } from './scenes/library';
import type { SampleServer } from './sampleServer/server';
import './demo.css';

const isEmbedded = () =>
  new URLSearchParams(window.location.search).get('embed') === '1'
  || new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('embed') === '1';

const isNarrow = () => window.innerWidth < SCENE_MIN_WIDTH
  && !new URLSearchParams(window.location.hash.split('?')[1] ?? '').has('framed');

const useToast = () => {
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const show = () => {
      setToast('This is a demo, so that is switched off.');
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setToast(null), 3500);
    };
    window.addEventListener('demo-blocked-action', show);
    return () => {
      window.removeEventListener('demo-blocked-action', show);
      if (timer) clearTimeout(timer);
    };
  }, []);
  return toast;
};

export const DemoApp: React.FC<{ server: SampleServer }> = ({ server }) => {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  const toast = useToast();
  const embed = isEmbedded();

  useEffect(() => {
    const onHash = () => {
      // A different demo page: start it clean.
      const next = parseHash(window.location.hash);
      if (next.page === 'scene' || route.page === 'scene') window.location.reload();
      else setRoute(next);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [route.page]);

  const stage = route.page === 'stage' ? demoStages.find(item => item.id === route.id) : undefined;

  return (
    <div className={embed ? 'demo-root' : 'demo-root demo-framed'}>
      {!embed && <header className="demo-strip">Audiobook Studio demo with sample data</header>}
      {route.page === 'app' && (
        <MemoryRouter>
          <Suspense fallback={null}>
            <App />
          </Suspense>
        </MemoryRouter>
      )}
      {route.page === 'scene' && isNarrow() && <NarrowScene id={route.id} embed={embed} />}
      {route.page === 'scene' && !isNarrow() && (
        <ScenePlayer scene={scenes.find(item => item.id === route.id)!} server={server} />
      )}
      {stage && (
        <DemoStage timeline={demoTimeline} title={stage.title} autoPlay>{stage.element}</DemoStage>
      )}
      {route.page === 'stages' && StageIndex && <StageIndex />}
      {route.page === 'styleguide' && StyleguidePage && <StyleguidePage />}
      {toast && <div role="status" aria-live="polite" className="demo-toast">{toast}</div>}
    </div>
  );
};
