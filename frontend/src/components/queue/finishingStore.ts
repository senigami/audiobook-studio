import { useSyncExternalStore } from 'react';

// Which jobs' rows read "Finishing..." right now, so the queue header says it at
// the same moment (#807). The rows write; the header only reads. A job can be on
// two surfaces at once, so each row that says it is counted.
let finishing: ReadonlyMap<string, number> = new Map();
const listeners = new Set<() => void>();

export const setJobFinishing = (jobId: string, on: boolean): void => {
    const next = new Map(finishing);
    const rows = (next.get(jobId) ?? 0) + (on ? 1 : -1);
    if (rows > 0) next.set(jobId, rows);
    else next.delete(jobId);
    finishing = next;
    listeners.forEach(listener => listener());
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export const useFinishingJobs = (): ReadonlyMap<string, number> => useSyncExternalStore(subscribe, () => finishing);
