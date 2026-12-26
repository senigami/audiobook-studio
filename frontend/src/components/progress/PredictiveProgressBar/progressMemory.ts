/**
 * Shared progress floor per job run: the furthest a bar has shown for
 * `${persistenceKey}:${startedAt}`.
 *
 * It outlives the bar on purpose. A queue surface that closes and reopens (the
 * Queue popover, the Queue page) mounts a fresh bar; reading the floor here is
 * what keeps that bar from restarting at 0 until the next backend update.
 * An entry leaves when its run ends (terminal status) or when the cap
 * evicts the least recently written key.
 */

const PROGRESS_MEMORY_MAX = 100;

const progressMemory = new Map<string, number>();

export const getProgressMemoryKey = (persistenceKey?: string, startedAt?: number): string | undefined =>
    persistenceKey ? `${persistenceKey}:${startedAt ?? 0}` : undefined;

export const getRememberedProgress = (memoryKey?: string): number =>
    memoryKey ? (progressMemory.get(memoryKey) ?? 0) : 0;

/** Record a floor. Re-inserting moves the key to the newest end, so the cap evicts idle runs first. */
export const rememberProgress = (memoryKey: string, value: number): void => {
    progressMemory.delete(memoryKey);
    progressMemory.set(memoryKey, value);
    if (progressMemory.size > PROGRESS_MEMORY_MAX) {
        const excess = progressMemory.size - PROGRESS_MEMORY_MAX;
        let count = 0;
        for (const key of progressMemory.keys()) {
            if (count >= excess) break;
            progressMemory.delete(key);
            count++;
        }
    }
};

export const forgetProgress = (memoryKey: string): void => {
    progressMemory.delete(memoryKey);
};

export const resetPredictiveProgressMemory = (persistenceKey?: string): void => {
    if (!persistenceKey) {
        progressMemory.clear();
        return;
    }
    for (const key of Array.from(progressMemory.keys())) {
        if (key.startsWith(`${persistenceKey}:`)) {
            progressMemory.delete(key);
        }
    }
};
