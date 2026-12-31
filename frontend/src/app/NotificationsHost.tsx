import { useRef, useEffect, useState } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import { ConfirmModal } from '@/components/overlays/ConfirmModal';
import { useToast } from '@/hooks/useToast';
import { APP_TOAST_DISMISS_EVENT, APP_TOAST_EVENT, type ToastAction, type ToastOptions } from '@/utils/toast';
import type { ToastState } from '@/hooks/useToast';

export interface ConfirmConfig {
  title: string;
  message: string;
  onConfirm: () => void;
  isDestructive?: boolean;
  confirmText?: string;
}

/**
 * Owns toast + confirm-modal state for the app shell, including the global
 * `APP_TOAST_EVENT` listener that lets any part of the app trigger a toast
 * without prop-drilling `showToast` everywhere.
 */
export function useNotifications() {
  const [confirmConfig, setConfirmConfig] = useState<ConfirmConfig | null>(null);
  const { toasts, showToast, dismissToast, dismissByKey } = useToast();

  useEffect(() => {
    const handler = (event: Event) => dismissByKey((event as CustomEvent<{ key: string }>).detail.key);
    window.addEventListener(APP_TOAST_DISMISS_EVENT, handler);
    return () => window.removeEventListener(APP_TOAST_DISMISS_EVENT, handler);
  }, [dismissByKey]);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string; action?: ToastAction } & ToastOptions>).detail;
      if (detail?.message) {
        showToast(detail.message, detail.action, { tone: detail.tone, detail: detail.detail, key: detail.key, ms: detail.ms });
      }
    };
    window.addEventListener(APP_TOAST_EVENT, handler);
    return () => window.removeEventListener(APP_TOAST_EVENT, handler);
  }, [showToast]);

  return { confirmConfig, setConfirmConfig, toasts, showToast, dismissToast };
}

interface NotificationsHostProps {
  confirmConfig: ConfirmConfig | null;
  onDismissConfirm: () => void;
  toasts: ToastState[];
  onDismissToast: (id: number) => void;
}

export function NotificationsHost({ confirmConfig, onDismissConfirm, toasts, onDismissToast }: NotificationsHostProps) {
  const stackRef = useRef<HTMLDivElement>(null);

  // Lets anything that opens under the toasts leave room for them.
  useEffect(() => {
    const stack = stackRef.current;
    if (!stack || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--toast-stack-height', `${stack.offsetHeight}px`);
    });
    observer.observe(stack);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <ConfirmModal
        isOpen={!!confirmConfig}
        title={confirmConfig?.title || ''}
        message={confirmConfig?.message || ''}
        onConfirm={() => {
          confirmConfig?.onConfirm();
          onDismissConfirm();
        }}
        onCancel={onDismissConfirm}
        isDestructive={confirmConfig?.isDestructive}
        confirmText={confirmConfig?.confirmText}
      />

      {/* Toast stack, newest on top. The live region is always mounted so AT announces the newest message. */}
      <div
        aria-live="polite"
        aria-atomic="true"
        style={{ position: 'fixed', bottom: '24px', left: '50%', transform: 'translateX(-50%)', zIndex: 'var(--z-toast)', pointerEvents: 'none' }}
      >
        <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>
          {toasts[0]?.visible ? [toasts[0].message, toasts[0].detail].filter(Boolean).join('. ') : ''}
        </span>
      </div>
      <div
        ref={stackRef}
        className="toast-stack"
        data-testid="toast-stack"
        style={{
          zIndex: 'var(--z-toast)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '8px',
          maxWidth: 'calc(100vw - 2rem)',
          pointerEvents: 'none',
        }}
      >
        {/* With reduced motion on, messages only fade. */}
        <MotionConfig reducedMotion="user">
        <AnimatePresence initial={false}>
          {toasts.filter(t => t.visible).map(toast => (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, y: 20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.95 }}
              style={{
                pointerEvents: 'auto',
                background: toast.tone === 'error' ? 'var(--action-danger)' : 'var(--as-ink)',
                color: toast.tone === 'error' ? 'var(--toast-error-fg)' : 'var(--text-on-accent)',
                padding: '12px 20px',
                borderRadius: '12px',
                boxShadow: 'var(--shadow-lg)',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                fontSize: 'var(--type-callout)',
                fontWeight: 600,
                minWidth: '300px',
                maxWidth: 'calc(100vw - 2rem)',
                justifyContent: 'space-between',
                border: '1px solid var(--glass-border)'
              }}
            >
              <span style={{ minWidth: 0, overflowWrap: 'break-word' }}>
                {toast.message}
                {toast.detail && (
                  <span style={{ display: 'block', fontWeight: 400, fontSize: 'var(--type-caption)', opacity: 0.9 }}>{toast.detail}</span>
                )}
              </span>
              {toast.action && (
                <button
                  className="toast-stack__action"
                  onClick={() => {
                    toast.action?.onClick();
                    onDismissToast(toast.id);
                  }}
                  style={{
                    background: toast.tone === 'error' ? 'var(--toast-error-action-bg)' : 'var(--action-primary)',
                    color: toast.tone === 'error' ? 'var(--toast-error-fg)' : 'var(--text-on-accent)',
                    padding: '4px 10px',
                    borderRadius: '6px',
                    fontSize: 'var(--type-caption)',
                    border: 'none',
                    cursor: 'pointer'
                  }}
                >
                  {toast.action.label}
                </button>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
        </MotionConfig>
      </div>
    </>
  );
}
