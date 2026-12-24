/**
 * The one confirmation shown before a running render is stopped, on the Queue
 * page and in the chapter editor alike. The stop takes effect at once, so this
 * dialog replaces the undo window that queued items keep.
 */
export interface StopRenderConfirmCopy {
  title: string;
  message: string;
  confirmText: string;
  cancelText: string;
  isDestructive: true;
}

/** `name` is what is rendering; `keepsLines` is true for chapter and line renders. */
export function stopRenderConfirmCopy(name: string, keepsLines: boolean): StopRenderConfirmCopy {
  const kept = keepsLines ? ' Lines already rendered are kept.' : '';
  return {
    title: 'Stop Rendering?',
    message: `${name} stops right away.${kept} This can't be undone.`,
    confirmText: 'Stop Rendering',
    cancelText: 'Keep Rendering',
    isDestructive: true,
  };
}
