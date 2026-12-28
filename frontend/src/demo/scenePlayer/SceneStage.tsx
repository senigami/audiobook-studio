/**
 * The inside of a scene's frame: the real app at desktop size, the steps that
 * drive it and the pointer. It reports to the page around it, which owns the
 * caption and the buttons.
 */
import React, { Suspense, useEffect, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import App from '@/app/App';
import { saveThemePref } from '@/utils/theme';
import type { SampleServer } from '../sampleServer/server';
import { playScene, type Scene, type SceneState } from './playScene';
import './scene.css';

export const SCENE_STATE = 'studio-scene-state';
export const SCENE_COMMAND = 'studio-scene-command';

const hashQuery = () => new URLSearchParams(window.location.hash.split('?')[1] ?? '');

export const SceneStage: React.FC<{ scene: Scene; server: SampleServer }> = ({ scene, server }) => {
  // Set the sample library up before the app first asks for it.
  useState(() => scene.setup?.(server));
  const [state, setState] = useState<SceneState | null>(null);

  useEffect(() => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches && hashQuery().get('play') !== '1';
    const report = (next: SceneState) => {
      setState(next);
      window.parent.postMessage({ type: SCENE_STATE, state: next }, window.location.origin);
    };
    const player = playScene(scene, {
      instant: still,
      // Run through unseen, then rest on the last frame until Play is pressed.
      onState: next => report(still && next.status !== 'error' ? { ...next, status: 'paused', pointer: null } : next),
    });
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      const { type, command, theme } = (event.data ?? {}) as { type?: string; command?: string; theme?: string };
      if (type === SCENE_COMMAND && command === 'pause') player.pause();
      if (type === SCENE_COMMAND && command === 'play') player.play();
      if (type === 'studio-scene' && (theme === 'light' || theme === 'dark')) saveThemePref(theme);
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      player.stop();
    };
  }, [scene]);

  return (
    <>
      <MemoryRouter initialEntries={[scene.startAt]}>
        <Suspense fallback={null}>
          <App />
        </Suspense>
      </MemoryRouter>
      {state?.pointer && (
        <div aria-hidden="true" className="scene-pointer" data-testid="scene-pointer"
          style={{ transform: `translate(${state.pointer.x}px, ${state.pointer.y}px)` }}>
          {state.taps > 0 && <span key={state.taps} className="scene-tap" data-testid="scene-tap" />}
          <svg viewBox="0 0 24 24" width="26" height="26">
            <path d="M5 2l14 11-7 1-4 7z" fill="#1c2b4a" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
        </div>
      )}
    </>
  );
};
