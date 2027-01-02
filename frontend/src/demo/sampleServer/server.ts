/** An in-memory stand-in for the backend: routes over one store, and a socket. */

import { createRenderer, snapshot } from './renders';
import { clipOf } from './clips';
import { createStore, segmentsOf, type Store } from './store';
import { NO_PLUGIN_UPDATES, WRITES, type Reply } from './writes';

export type { Reply };

declare global {
  interface Window {
    __demoMisses?: string[];
  }
}

const STOCK_VOICES = [
  { voice_id: 'rowan', id: 'rowan', name: 'Rowan', category: 'premade', labels: { gender: 'male' }, preview_url: null },
  { voice_id: 'wren', id: 'wren', name: 'Wren', category: 'premade', labels: { gender: 'female' }, preview_url: null },
];

export const createSampleServer = () => {
  const store: Store = createStore();
  const listeners = new Set<(frame: unknown) => void>();
  const emit = (frame: unknown) => listeners.forEach(listener => listener(structuredClone(frame)));
  const renderer = createRenderer(() => store, emit);
  window.__demoMisses = [];

  const read = (path: string): Reply => {
    const { answers } = store;
    // Home repeats other answers; keep it in step with what has been changed.
    if (path === '/api/home') {
      return {
        status: 200,
        body: {
          ...answers[path], paused: store.paused, projects: answers['/api/projects'],
          speakers: answers['/api/speakers'], speaker_profiles: answers['/api/speaker-profiles'],
        },
      };
    }
    // The demo has no way out to Hugging Face, so a search finds nothing.
    if (path === '/api/voices/huggingface/search') return { status: 200, body: { version: 1, results: [], has_more: false } };
    // A cloud engine's own voices come from its service, so these are made up here.
    if (path === '/api/engines/elevenlabs/voices') {
      return { status: 200, body: { voices: STOCK_VOICES } };
    }
    // Added up from the sample library; it has no render history for speed or voice use.
    if (path === '/api/system/insights') {
      const projects = Object.values(answers['/api/projects'] ?? {}) as Array<{ id: string }>;
      const chapters = projects.flatMap(project => (answers[`/api/projects/${project.id}/chapters`] ?? []) as Array<Record<string, any>>);
      const done = chapters.filter(chapter => chapter.audio_status === 'done');
      const total = (field: string) => done.reduce((sum, chapter) => sum + (Number(chapter[field]) || 0), 0);
      return {
        status: 200,
        body: {
          insights_version: 1, render_speed: [], voices: [], sample_window_days: 180,
          library: {
            books: projects.length, chapters: chapters.length, chapters_rendered: done.length,
            words_rendered: total('word_count'), audio_seconds: total('audio_length_seconds'),
          },
        },
      };
    }
    if (path === '/api/settings/tts-api/requests') return { status: 200, body: { version: 1, requests: [] } };
    if (path === '/api/templates') return { status: 200, body: { version: 1, templates: [] } };
    if (path === '/api/engines/updates') return { status: 200, body: NO_PLUGIN_UPDATES };
    // No account stands behind the demo's cloud engines, so there is no allowance to report.
    const usage = /^\/api\/engines\/([^/]+)\/usage$/.exec(path);
    if (usage) return { status: 200, body: { engine_id: usage[1], usage: null } };
    // The tour never restarts mid-job, so nothing is ever held for a resume-or-discard answer.
    if (path === '/api/processing_queue/interrupted') return { status: 200, body: { jobs: [] } };
    // The sample books carry no listening notes.
    if (/^\/api\/chapters\/[^/]+\/notes$/.test(path)) return { status: 200, body: { version: 1, notes: [] } };
    // Casting Call reads a live chapter; the tour has none to read.
    if (/^\/api\/chapters\/[^/]+\/casting-suggestions$/.test(path)) {
      return { status: 200, body: { version: 1, characters: [], lines: [] } };
    }
    // Recorded as the real server answers while outside access is off.
    if (path === '/api/v1/tts/engines') return { status: 403, body: answers[path] };
    if (path in answers) return { status: 200, body: answers[path] };
    // The demo measures no audio and keeps no export settings; the pages go without them.
    if (path.endsWith('/assets/loudness') || path.endsWith('/finishing')) {
      return { status: 404, body: { detail: 'Not available in the demo' } };
    }
    // A chapter never rendered has no timing, on the real server too.
    if (path.endsWith('/timing')) return { status: 404, body: { detail: 'Timing unavailable' } };
    window.__demoMisses!.push(path);
    return { status: 404, body: { detail: 'Not in the sample library' } };
  };

  const switchedOff = (route: string, verb: string): Reply => {
    window.dispatchEvent(new CustomEvent('demo-blocked-action', { detail: { path: route, method: verb } }));
    return { status: 403, body: { status: 'error', message: 'This is a demo, so that is switched off.' } };
  };

  const handle = (method: string, path: string, body: Record<string, any> = {}): Reply => {
    const route = decodeURIComponent(path.split('?')[0]);
    const verb = method.toUpperCase();
    // A download is a read, but the demo has no file to hand over.
    if (route.endsWith('/bundle/download')) return switchedOff(route, verb);
    if (verb === 'GET' || verb === 'HEAD') {
      const reply = read(route);
      return { ...reply, body: structuredClone(reply.body) };
    }
    for (const [writeMethod, pattern, handler] of WRITES) {
      const match = writeMethod === verb ? pattern.exec(route) : null;
      if (!match) continue;
      const reply = handler({ store, emit, renderer, body, params: match.slice(1) });
      if (!reply) continue;
      return { ...reply, body: structuredClone(reply.body) };
    }
    return switchedOff(route, verb);
  };

  return {
    handle,
    subscribe(listener: (frame: unknown) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    renderedChapters: (): string[] => Object.values(store.answers['/api/projects']).flatMap((project: any) =>
      (store.answers[`/api/projects/${project.id}/chapters`] ?? [])
        .filter((chapter: any) => chapter.audio_status === 'done').map((chapter: any) => chapter.id)),
    /** The clips a chapter is made of, in reading order. */
    clipsOf: (chapterId: string): string[] =>
      segmentsOf(store, chapterId).map(line => clipOf(line)?.file).filter((file): file is string => !!file),
    /** What the real server sends a new socket. */
    hello: () => snapshot(store),
    hold: renderer.hold,
    setRenderPace: renderer.setPace,
  };
};

export type SampleServer = ReturnType<typeof createSampleServer>;
