/** Puts the sample server where the app looks: fetch, the socket, and addresses in the page. */

import { isServerPath, joinChapter, sampleAsset } from './assets';
import type { SampleServer } from './server';

const readBody = async (body: BodyInit | null | undefined): Promise<Record<string, any>> => {
  if (!body) return {};
  if (body instanceof URLSearchParams) return Object.fromEntries(body.entries());
  if (body instanceof FormData) {
    // A chapter's manuscript is read here; other files are only named.
    return Object.fromEntries(await Promise.all([...body.entries()].map(async ([key, value]) =>
      [key, key === 'file' && value instanceof File ? await value.text() : value])));
  }
  try {
    return JSON.parse(String(body));
  } catch {
    return {};
  }
};

const installFetch = (server: SampleServer) => {
  const original = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url;
    if (!isServerPath(url)) return original(input, init);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && (!url.startsWith('/api/') || /\/assets\/(audio|segment)/.test(url))) {
      const address = sampleAsset(url);
      if (address) return original(address);
      return new Response(JSON.stringify({ message: "The demo has no audio for changed lines or new voices." }), {
        status: 403, headers: { 'Content-Type': 'application/json' },
      });
    }
    const { status, body } = server.handle(method, url, await readBody(init?.body));
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  };
};

const installSocket = (server: SampleServer) => {
  class SampleSocket extends EventTarget {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;
    readyState = 0;
    onopen: ((event: Event) => void) | null = null;
    onmessage: ((event: MessageEvent) => void) | null = null;
    onclose: ((event: Event) => void) | null = null;
    onerror: ((event: Event) => void) | null = null;
    private leave: (() => void) | null = null;

    constructor() {
      super();
      setTimeout(() => {
        if (this.readyState !== 0) return;
        this.readyState = 1;
        this.leave = server.subscribe(frame => this.push(frame));
        this.onopen?.(new Event('open'));
        this.push(server.hello());
      }, 0);
    }

    private push(frame: unknown) {
      this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(frame) }));
    }

    send(data: string) {
      if (JSON.parse(data)?.type === 'jobs_snapshot_request') queueMicrotask(() => this.push(server.hello()));
    }

    close() {
      this.readyState = 3;
      this.leave?.();
      this.onclose?.(new Event('close'));
    }
  }
  window.WebSocket = SampleSocket as unknown as typeof WebSocket;
};

/** A download or a server page opens a tab of its own, which would leave the demo. */
const installWindowOpen = () => {
  const original = window.open.bind(window);
  window.open = (url, ...rest) => {
    if (!isServerPath(String(url ?? ''))) return original(url, ...rest);
    window.dispatchEvent(new CustomEvent('demo-blocked-action'));
    return null;
  };
};

const installAddresses = () => {
  const rewrite = (value: string) => (isServerPath(value) ? sampleAsset(value) : value);
  const setAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (this: Element, name: string, value: string) {
    // Links between screens are the router's; only files and server pages are swapped.
    const swap = name === 'src' || name === 'poster' || (name === 'href' && /^\/(api|out|projects)\//.test(String(value)));
    setAttribute.call(this, name, swap ? rewrite(String(value)) : value);
  };
  for (const [proto, property] of [
    [HTMLMediaElement.prototype, 'src'], [HTMLImageElement.prototype, 'src'], [HTMLAnchorElement.prototype, 'href'],
  ] as const) {
    const real = Object.getOwnPropertyDescriptor(proto, property)!;
    Object.defineProperty(proto, property, {
      ...real,
      set(this: Element, value: string) { real.set!.call(this, rewrite(String(value))); },
    });
  }
  document.addEventListener('click', event => {
    const link = (event.target as Element | null)?.closest?.('a[href="#"]');
    if (!link) return;
    event.preventDefault();
    window.dispatchEvent(new CustomEvent('demo-blocked-action'));
  }, true);
};

/**
 * Keeps the demo's settings to itself: served by a running Studio, it would
 * otherwise write into the real app's storage.
 */
const installStorage = () => {
  let theme: string | null = null;
  try {
    theme = window.localStorage.getItem('studio-theme');
  } catch {
    // Storage can be switched off in the browser; the demo's own is used either way.
  }
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    const items = new Map<string, string>();
    const memory: Storage = {
      get length() { return items.size; },
      clear: () => items.clear(),
      getItem: key => items.get(key) ?? null,
      key: index => [...items.keys()][index] ?? null,
      removeItem: key => { items.delete(key); },
      setItem: (key, value) => { items.set(key, String(value)); },
    };
    Object.defineProperty(window, name, { value: memory, configurable: true });
  }
  if (theme) window.localStorage.setItem('studio-theme', theme);
};

/** Joins a chapter's sound at the start, and again whenever one of its renders ends. */
const installSound = (server: SampleServer) => {
  const join = (chapterId: string) => joinChapter(chapterId, server.clipsOf(chapterId))
    .catch(error => console.error('Failed to load the demo sound', error));
  server.renderedChapters().forEach(join);
  server.subscribe((frame: any) => {
    if (frame.topic === 'chapters.lifecycle' && frame.ids?.chapterId) void join(frame.ids.chapterId);
  });
};

export const installSampleServer = (server: SampleServer) => {
  installStorage();
  installFetch(server);
  installSocket(server);
  installWindowOpen();
  installAddresses();
  installSound(server);
};
