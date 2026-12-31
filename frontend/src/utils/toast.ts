export const APP_TOAST_EVENT = 'studio-toast';

/**
 * Default duration (ms) a toast stays visible. Delete-adjacent call sites that
 * schedule an undoable action reuse this same window so the action commits
 * right as the toast (and its Undo affordance) disappears.
 */
export const TOAST_VISIBLE_MS = 4000;

/**
 * How long a toast that offers Undo stays up (owner-approved mockup 4c). Deletes
 * that wait out the undo window commit after this same time, so the toast and
 * the request end together.
 */
export const TOAST_UNDO_MS = 10000;

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  /** `error` paints the toast red; it stays up longer when it carries an action. */
  tone?: 'error';
  /** Second line under the message, e.g. what still holds after a failure. */
  detail?: string;
  /** Names the toast so whoever made it can take it away again. */
  key?: string;
  /** How long it stays up, when the default is too short to read it. */
  ms?: number;
}

/** How long an error toast that offers an action ("Try again") stays up. */
export const TOAST_ERROR_ACTION_MS = 10000;

export function emitToast(message: string, action?: ToastAction, options?: ToastOptions): void {
  window.dispatchEvent(new CustomEvent(APP_TOAST_EVENT, { detail: { message, action, ...options } }));
}

export const APP_TOAST_DISMISS_EVENT = 'studio-toast-dismiss';

export function dismissToastByKey(key: string): void {
  window.dispatchEvent(new CustomEvent(APP_TOAST_DISMISS_EVENT, { detail: { key } }));
}
