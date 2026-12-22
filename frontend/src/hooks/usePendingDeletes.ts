import { useCallback, useEffect, useRef, useState } from 'react';
import { emitToast, TOAST_VISIBLE_MS } from '@/utils/toast';

export interface PendingDeleteOptions {
    /** Toast text shown with Undo, e.g. `Deleted Chapter 7`. */
    message: string;
    /** The real delete (and refresh). Throw or reject to signal failure. */
    run: () => Promise<unknown>;
    /** Red toast title when the server refuses, e.g. `Couldn't delete Chapter 7`. */
    failureMessage: string;
    /** Other keys hidden together with the row (a speaker's variants). */
    alsoHide?: readonly string[];
}

interface Entry extends PendingDeleteOptions {
    timer: ReturnType<typeof setTimeout>;
}

/**
 * One shared approach for undoable deletes: the row hides at once, the real
 * request waits for the undo window, Undo restores the row, a failure restores
 * it too with a red "Try again" toast, and leaving the page commits what is
 * still pending instead of dropping it.
 */
export function usePendingDeletes() {
    const [hiddenIds, setHiddenIds] = useState<ReadonlySet<string>>(new Set());
    const pendingRef = useRef<Record<string, Entry>>({});
    const mountedRef = useRef(true);

    const setHidden = useCallback((id: string, hidden: boolean, also: readonly string[] = []) => {
        if (!mountedRef.current) return;
        setHiddenIds(prev => {
            const keys = [id, ...also];
            if (keys.every(k => prev.has(k) === hidden)) return prev;
            const next = new Set(prev);
            keys.forEach(k => { if (hidden) next.add(k); else next.delete(k); });
            return next;
        });
    }, []);

    const commit = useCallback(async (id: string, schedule: (id: string, o: PendingDeleteOptions) => void) => {
        const entry = pendingRef.current[id];
        if (!entry) return;
        delete pendingRef.current[id];
        try {
            await entry.run();
            setHidden(id, false, entry.alsoHide);
        } catch (e) {
            console.error(entry.failureMessage, e);
            setHidden(id, false, entry.alsoHide);
            emitToast(entry.failureMessage, {
                label: 'Try again',
                onClick: () => schedule(id, entry),
            }, { tone: 'error', detail: 'It is back in the list.' });
        }
    }, [setHidden]);

    const schedule = useCallback((id: string, options: PendingDeleteOptions) => {
        const existing = pendingRef.current[id];
        if (existing) clearTimeout(existing.timer);
        setHidden(id, true, options.alsoHide);
        pendingRef.current[id] = {
            ...options,
            timer: setTimeout(() => { void commit(id, schedule); }, TOAST_VISIBLE_MS),
        };
        emitToast(options.message, {
            label: 'Undo',
            onClick: () => {
                const pending = pendingRef.current[id];
                // Too late: the request already went out. Keep the row hidden
                // rather than show something that is being deleted.
                if (!pending) return;
                clearTimeout(pending.timer);
                delete pendingRef.current[id];
                setHidden(id, false, pending.alsoHide);
            },
        });
    }, [commit, setHidden]);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            // Leaving the page must not drop a delete the user already made.
            Object.values(pendingRef.current).forEach(entry => {
                clearTimeout(entry.timer);
                void entry.run().catch(e => {
                    // The page is gone but the toast host is not: still say so.
                    console.error(entry.failureMessage, e);
                    emitToast(entry.failureMessage, undefined, { tone: 'error', detail: 'It was not deleted.' });
                });
            });
            pendingRef.current = {};
        };
    }, []);

    return { hiddenIds, schedule };
}
