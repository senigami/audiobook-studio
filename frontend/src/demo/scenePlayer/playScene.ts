/**
 * Plays a scene's steps against the page. No React: it finds the real controls,
 * points at them and sends them real DOM events.
 */
import type { SampleServer } from '../sampleServer/server';

export interface Step {
  caption: string;
  /** A CSS selector, optionally ending in :text("Label") for a control named only by its words. */
  target: string;
  act?: 'click' | 'type' | 'enter' | 'drag' | 'show';
  /** What `type` enters; for a file input, the file's contents. */
  text?: string;
  /** Where `drag` lets go, or the hidden file field that `type` fills for the visible `target`. */
  to?: string;
  waitFor?: string;
  holdMs?: number;
}

export interface Scene {
  id: string;
  title: string;
  startAt: string;
  setup?: (server: SampleServer) => void;
  steps: Step[];
}

export const defineScene = (scene: Scene): Scene => scene;

export type SceneStatus = 'playing' | 'paused' | 'done' | 'error';

export interface SceneState {
  status: SceneStatus;
  step: number;
  caption: string;
  pointer: { x: number; y: number } | null;
  taps: number;
  error: string | null;
}

export const FIND_TIMEOUT_MS = 5000;
const MOVE_MS = 800;
const HOLD_MS = 1500;
const POLL_MS = 50;
const WIDE_TARGET_X = 120;

const TEXT_SUFFIX = /^(.*?):text\("(.*)"\)$/;

const visible = (element: Element) =>
  element.getClientRects().length > 0 || (element as HTMLInputElement).type === 'file';

export const findTarget = (selector: string, root: ParentNode = document): HTMLElement | null => {
  const [, css = selector, label] = TEXT_SUFFIX.exec(selector) ?? [];
  return ([...root.querySelectorAll(css)] as HTMLElement[]).find(element =>
    visible(element) && (label === undefined || element.textContent?.trim() === label)) ?? null;
};

/** Whether a person looking at the stage could see the control and press it. */
const onStage = (element: HTMLElement) => {
  const { x, y } = centre(element);
  if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return false;
  if (element.checkVisibility && !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
  const hit = document.elementFromPoint(x, y);
  return !!hit && element.contains(hit);
};

const centre = (element: Element) => {
  const box = element.getBoundingClientRect();
  // Words sit at the left of a wide row, and a narrow view follows this point.
  return { x: box.left + Math.min(box.width / 2, WIDE_TARGET_X), y: box.top + box.height / 2 };
};

const pointerEvent = (element: Element, type: string, at: { x: number; y: number }, buttons: number) => {
  const Kind = type.startsWith('pointer') && typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
  element.dispatchEvent(new Kind(type, {
    bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button: 0, buttons,
    pointerId: 1, isPrimary: true, pointerType: 'mouse',
  } as PointerEventInit));
};

const click = (element: HTMLElement) => {
  const at = centre(element);
  pointerEvent(element, 'pointerdown', at, 1);
  pointerEvent(element, 'mousedown', at, 1);
  pointerEvent(element, 'pointerup', at, 0);
  pointerEvent(element, 'mouseup', at, 0);
  element.click();
};

/** React watches the native setter, so the value has to go through it. */
const enter = (element: HTMLElement, text: string) => {
  if (element instanceof HTMLInputElement && element.type === 'file') {
    const files = new DataTransfer();
    files.items.add(new File([text], element.accept.includes('audio') ? 'sample.wav' : 'The Ferry.txt'));
    element.files = files.files;
  } else {
    const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, text);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  }
  element.dispatchEvent(new Event('change', { bubbles: true }));
};

export interface PlayOptions {
  onState: (state: SceneState) => void;
  /** Wait at the start until play() is called, for reduced motion. */
  paused?: boolean;
}

export const playScene = (scene: Scene, { onState, paused = false }: PlayOptions) => {
  let state: SceneState = { status: paused ? 'paused' : 'playing', step: 0, caption: '', pointer: null, taps: 0, error: null };
  let stopped = false;
  let resume: (() => void) | null = null;

  const set = (change: Partial<SceneState>) => {
    state = { ...state, ...change };
    if (!stopped) onState(state);
  };

  const tick = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
  const running = () => state.status === 'paused' && !stopped
    ? new Promise<void>(resolve => { resume = resolve; })
    : Promise.resolve();

  /** A wait that stands still while the scene is paused. */
  const wait = async (ms: number) => {
    let left = ms;
    do {
      await running();
      await tick(Math.min(left, POLL_MS));
      left -= POLL_MS;
    } while (left > 0 && !stopped);
  };

  const find = async (selector: string) => {
    for (let waited = 0; waited <= FIND_TIMEOUT_MS && !stopped; waited += POLL_MS) {
      await running();
      const found = findTarget(selector);
      if (found) return found;
      await tick(POLL_MS);
    }
    throw new Error(selector);
  };

  const reveal = async (selector: string) => {
    for (let waited = 0; waited <= FIND_TIMEOUT_MS && !stopped; waited += POLL_MS) {
      const found = await find(selector);
      found.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      // "Nearest" leaves a control where a pinned bar covers it; the middle does not.
      if (!onStage(found)) found.scrollIntoView({ block: 'center', inline: 'nearest' });
      if (onStage(found)) return found;
      await tick(POLL_MS);
    }
    throw new Error(`${selector} is off the stage, covered or invisible`);
  };

  /** Points at the control until it stays under the pointer: a page can still be settling. */
  const pointAt = async (selector: string) => {
    for (let tries = 0; tries < 5 && !stopped; tries++) {
      const aim = centre(await reveal(selector));
      set({ pointer: aim });
      await wait(MOVE_MS);
      const target = await reveal(selector);
      const box = target.getBoundingClientRect();
      if (aim.x >= box.left && aim.x <= box.right && aim.y >= box.top && aim.y <= box.bottom) return target;
    }
    throw new Error(`${selector} keeps moving`);
  };

  const run = async () => {
    await running();
    for (const [index, step] of scene.steps.entries()) {
      if (stopped) return;
      try {
        set({ step: index + 1, caption: step.caption });
        const target = await pointAt(step.target);
        const act = step.act ?? 'show';
        if (act !== 'show') set({ taps: state.taps + 1 });
        if (act === 'click') click(target);
        if (act === 'type') enter(step.to ? await find(step.to) : target, step.text ?? '');
        if (act === 'enter') {
          for (const type of ['keydown', 'keyup']) {
            target.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
          }
        }
        if (act === 'drag') {
          const start = centre(target);
          const end = centre(await find(step.to!));
          pointerEvent(target, 'pointerdown', start, 1);
          for (let i = 1; i <= 12; i++) {
            const at = { x: start.x + ((end.x - start.x) * i) / 12, y: start.y + ((end.y - start.y) * i) / 12 };
            pointerEvent(target, 'pointermove', at, 1);
            set({ pointer: at });
            await wait(POLL_MS);
          }
          pointerEvent(target, 'pointerup', end, 0);
        }
        if (step.waitFor) await find(step.waitFor);
        await wait(step.holdMs ?? HOLD_MS);
      } catch (error) {
        const reason = (error as Error).message;
        const problem = /invisible$|moving$/.test(reason) ? reason : `nothing matches ${reason}`;
        set({ status: 'error', error: `Scene ${scene.id}, step ${index + 1}: ${problem}` });
        console.error(state.error);
        return;
      }
    }
    // A pause in the last moments holds here.
    await running();
    if (!stopped) set({ status: 'done' });
  };

  set({});
  void run();

  return {
    pause() {
      if (state.status === 'playing') set({ status: 'paused' });
    },
    play() {
      if (state.status !== 'paused') return;
      set({ status: 'playing' });
      resume?.();
    },
    stop() {
      stopped = true;
      resume?.();
    },
  };
};
