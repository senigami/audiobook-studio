/**
 * One scene: the real app, a pointer and tap ring over it, and a caption bar.
 * The app is inert: the scene drives it, the person watching cannot.
 */
import React, { Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MemoryRouter } from 'react-router-dom';
import App from '@/app/App';
import { saveThemePref } from '@/utils/theme';
import type { SampleServer } from '../sampleServer/server';
import { playScene, type Scene, type SceneState } from './playScene';
import './scene.css';

const LOOP_PAUSE_MS = 4000;

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const askedToPlay = () => new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('play') === '1';

/** Keeps everything but the caption layer out of reach, dialogs added to the body included. */
const useInertPage = (layer: HTMLElement) => {
  useEffect(() => {
    const lock = () => {
      for (const child of Array.from(document.body.children)) {
        if (child === layer || child.tagName === 'SCRIPT' || child.hasAttribute('inert')) continue;
        child.setAttribute('inert', '');
        child.setAttribute('aria-hidden', 'true');
      }
    };
    lock();
    const observer = new MutationObserver(lock);
    observer.observe(document.body, { childList: true });
    return () => observer.disconnect();
  }, [layer]);
};

export const ScenePlayer: React.FC<{ scene: Scene; server: SampleServer }> = ({ scene, server }) => {
  // Set the sample library up before the app first asks for it.
  useState(() => scene.setup?.(server));
  const [layer] = useState(() => {
    const element = document.createElement('div');
    element.className = 'scene-layer';
    return document.body.appendChild(element);
  });
  const [state, setState] = useState<SceneState | null>(null);
  const player = useRef<ReturnType<typeof playScene> | null>(null);
  const still = reducedMotion() && !askedToPlay();
  useInertPage(layer);

  useEffect(() => {
    document.body.classList.add('scene-page');
    const framed = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('framed');
    if (framed) document.body.style.setProperty('--scene-zoom', String(1 / Number(framed)));
    const running = playScene(scene, {
      instant: still,
      // Run through unseen, then rest on the last frame until Play is pressed.
      onState: next => setState(still && next.status !== 'error'
        ? { ...next, status: 'paused', pointer: null }
        : next),
    });
    player.current = running;
    return () => running.stop();
  }, [scene, still]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const { type, theme } = (event.data ?? {}) as { type?: string; theme?: string };
      if (event.origin !== window.location.origin || type !== 'studio-scene') return;
      if (theme === 'light' || theme === 'dark') saveThemePref(theme);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (state?.status !== 'done') return;
    const timer = setTimeout(() => window.location.reload(), LOOP_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [state?.status]);

  const toggle = () => {
    if (still) {
      const [path] = window.location.hash.split('?');
      const query = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
      query.set('play', '1');
      window.history.replaceState(null, '', `${path}?${query}`);
      window.location.reload();
    } else if (state?.status === 'paused') player.current?.play();
    else player.current?.pause();
  };

  const status = state?.status ?? 'playing';
  return (
    <>
      <MemoryRouter initialEntries={[scene.startAt]}>
        <Suspense fallback={null}>
          <App />
        </Suspense>
      </MemoryRouter>
      {createPortal(
        <div data-testid="scene" data-scene-id={scene.id} data-scene-state={status} data-scene-step={state?.step ?? 0}>
          {state?.pointer && (
            <div aria-hidden="true" className="scene-pointer" data-testid="scene-pointer"
              style={{ transform: `translate(${state.pointer.x}px, ${state.pointer.y}px)` }}>
              {state.taps > 0 && <span key={state.taps} className="scene-tap" data-testid="scene-tap" />}
              <svg viewBox="0 0 24 24" width="26" height="26">
                <path d="M5 2l14 11-7 1-4 7z" fill="#1c2b4a" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
              </svg>
            </div>
          )}
          <div className="scene-bar">
            <p aria-live="polite" data-testid="scene-caption">
              {state?.error ?? state?.caption ?? scene.title}
            </p>
            <button type="button" className="btn-secondary" onClick={toggle} disabled={status === 'error' || status === 'done'}>
              {status === 'paused' ? 'Play' : 'Pause'}
            </button>
          </div>
        </div>,
        layer,
      )}
    </>
  );
};
