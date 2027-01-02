import { useSyncExternalStore } from 'react';

// Which jobs' rows read "Finishing..." right now, so the queue header says it at
// the same moment (#807). The rows write; the header only reads.
let finishing: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

export const setJobFinishing = (jobId: string, on: boolean): void => {
    if (finishing.has(jobId) === on) return;
    const next = new Set(finishing);
    if (on) next.add(jobId);
    else next.delete(jobId);
    finishing = next;
    listeners.forEach(listener => listener());
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export const useFinishingJobs = (): ReadonlySet<string> => useSyncExternalStore(subscribe, () => finishing);
