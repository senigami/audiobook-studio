/**
 * A scene page: the app in a frame of fixed desktop size, with a caption bar
 * below it. The frame is inert: the scene drives it, the person watching cannot.
 * On a small screen the frame stops shrinking and the view follows the pointer.
 */
import React, { useEffect, useRef, useState } from 'react';
import { saveThemePref } from '@/utils/theme';
import type { Scene, SceneState } from './playScene';
import { SCENE_COMMAND, SCENE_STATE } from './SceneStage';
import './scene.css';

const STAGE = { width: 1100, height: 700 };
const MIN_SCALE = 0.8;
const LOOP_PAUSE_MS = 4000;

/** Centred while the stage fits; otherwise the point is brought to the middle, never past an edge. */
const offset = (view: number, stage: number, point: number) =>
  stage <= view ? (view - stage) / 2 : Math.min(0, Math.max(view - stage, view / 2 - point));

export const ScenePlayer: React.FC<{ scene: Scene; embed: boolean }> = ({ scene, embed }) => {
  const [state, setState] = useState<SceneState | null>(null);
  const [run, setRun] = useState({ count: 0, play: false });
  const [view, setView] = useState({ width: STAGE.width, height: STAGE.height });
  const [focus, setFocus] = useState({ x: 0, y: 0 });
  const viewRef = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const theme = useRef<string | null>(null);

  const send = (message: object) => frame.current?.contentWindow?.postMessage(message, window.location.origin);

  useEffect(() => {
    const measure = () => {
      const element = viewRef.current;
      if (element) setView({ width: element.clientWidth, height: element.clientHeight });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = (event.data ?? {}) as { type?: string; theme?: string; state?: SceneState };
      if (event.source === frame.current?.contentWindow) {
        if (data.type !== SCENE_STATE || !data.state) return;
        setState(data.state);
        if (data.state.pointer) setFocus(data.state.pointer);
        // A new frame starts in the stored theme, so it is told again.
        if (theme.current && data.state.step <= 1) send({ type: 'studio-scene', theme: theme.current });
      } else if (data.type === 'studio-scene' && (data.theme === 'light' || data.theme === 'dark')) {
        theme.current = data.theme;
        saveThemePref(data.theme);
        send(data);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (state?.status !== 'done') return;
    const timer = setTimeout(() => {
      setState(null);
      setRun(last => ({ count: last.count + 1, play: last.play }));
    }, LOOP_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [state?.status]);

  const status = state?.status ?? 'playing';
  const toggle = () => {
    // With reduced motion nothing has played yet: start the scene from the top.
    if (status === 'paused' && !run.play && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setState(null);
      setRun(last => ({ count: last.count + 1, play: true }));
    } else {
      send({ type: SCENE_COMMAND, command: status === 'paused' ? 'play' : 'pause' });
    }
  };

  const scale = Math.max(MIN_SCALE, Math.min(1, view.width / STAGE.width, view.height / STAGE.height));
  const x = offset(view.width, STAGE.width * scale, focus.x * scale);
  const y = offset(view.height, STAGE.height * scale, focus.y * scale);

  return (
    <div className={embed ? 'scene scene--embed' : 'scene'} data-testid="scene" data-scene-id={scene.id}
      data-scene-state={status} data-scene-step={state?.step ?? 0}>
      <div className="scene-view" ref={viewRef}>
        <iframe
          key={run.count}
          ref={frame}
          title="Scene"
          aria-hidden="true"
          tabIndex={-1}
          {...{ inert: true }}
          src={`${window.location.pathname}#/scene/${scene.id}?embed=1&stage=1${run.play ? '&play=1' : ''}`}
          style={{ ...STAGE, transform: `translate(${x}px, ${y}px) scale(${scale})` }}
        />
      </div>
      <div className="scene-bar">
        <p aria-live="polite" data-testid="scene-caption">
          {state?.error ?? state?.caption ?? scene.title}
        </p>
        <button type="button" className="btn-glass" onClick={toggle} disabled={status === 'error' || status === 'done'}>
          {status === 'paused' ? 'Play' : 'Pause'}
        </button>
      </div>
    </div>
  );
};
