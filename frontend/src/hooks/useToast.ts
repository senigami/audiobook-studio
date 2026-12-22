import { useCallback, useEffect, useRef, useState } from 'react';
import { TOAST_ERROR_ACTION_MS, TOAST_VISIBLE_MS, type ToastAction, type ToastOptions } from '@/utils/toast';

export interface ToastState {
  message: string;
  visible: boolean;
  action?: ToastAction;
  tone?: 'error';
  detail?: string;
}

export const useToast = () => {
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string, action?: ToastAction, options?: ToastOptions) => {
    // Clear any pending timeout before setting a new one
    if (toastTimeoutRef.current !== null) {
      clearTimeout(toastTimeoutRef.current);
    }
    setToast({ message, visible: true, action, tone: options?.tone, detail: options?.detail });
    const ms = options?.tone === 'error' && action ? TOAST_ERROR_ACTION_MS : TOAST_VISIBLE_MS;
    toastTimeoutRef.current = setTimeout(() => setToast(prev => prev ? { ...prev, visible: false } : null), ms);
  }, []);

  const dismissToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    return () => {
      // Clear any pending toast timeout on unmount
      if (toastTimeoutRef.current !== null) {
        clearTimeout(toastTimeoutRef.current);
      }
    };
  }, []);

  return { toast, showToast, dismissToast };
};
