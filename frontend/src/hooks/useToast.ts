import { useCallback, useEffect, useRef, useState } from 'react';
import { TOAST_ERROR_ACTION_MS, TOAST_UNDO_MS, TOAST_VISIBLE_MS, type ToastAction, type ToastOptions } from '@/utils/toast';

export interface ToastState {
  id: number;
  message: string;
  visible: boolean;
  action?: ToastAction;
  tone?: 'error';
  detail?: string;
  key?: string;
}

/** Toasts shown at once; a fourth pushes the oldest out. */
export const MAX_TOASTS = 3;

/**
 * A small stack of toasts, newest first. Each toast keeps its own timer, so a
 * second toast never replaces the first: an Undo stays reachable while a
 * failure toast for another item is showing.
 */
export const useToast = () => {
  const [toasts, setToasts] = useState<ToastState[]>([]);
  const timersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const nextIdRef = useRef(1);

  const dismissToast = useCallback((id?: number) => {
    setToasts(prev => {
      const target = id ?? prev[0]?.id;
      if (target === undefined) return prev;
      const timer = timersRef.current.get(target);
      if (timer !== undefined) clearTimeout(timer);
      timersRef.current.delete(target);
      return prev.filter(t => t.id !== target);
    });
  }, []);

  const showToast = useCallback((message: string, action?: ToastAction, options?: ToastOptions) => {
    const id = nextIdRef.current++;
    const ms = options?.ms ? options.ms : options?.tone === 'error' && action ? TOAST_ERROR_ACTION_MS : action ? TOAST_UNDO_MS : TOAST_VISIBLE_MS;
    timersRef.current.set(id, setTimeout(() => {
      timersRef.current.delete(id);
      setToasts(prev => prev.filter(t => t.id !== id));
    }, ms));
    setToasts(prev => {
      const next = [{ id, message, visible: true, action, tone: options?.tone, detail: options?.detail, key: options?.key }, ...prev];
      for (const dropped of next.slice(MAX_TOASTS)) {
        const timer = timersRef.current.get(dropped.id);
        if (timer !== undefined) clearTimeout(timer);
        timersRef.current.delete(dropped.id);
      }
      return next.slice(0, MAX_TOASTS);
    });
  }, []);

  // The toast's own timer still runs out; it then finds nothing to remove.
  const dismissByKey = useCallback((key: string) => {
    setToasts(prev => prev.filter(t => t.key !== key));
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      // Clear every pending toast timeout on unmount
      timers.forEach(clearTimeout);
      timers.clear();
    };
  }, []);

  return { toasts, toast: toasts[0] ?? null, showToast, dismissToast, dismissByKey };
};
