import { api } from '@/api';

export type ScratchRenderOutcome = 'done' | 'failed' | 'timeout' | 'cancelled';

const POLL_INTERVAL_MS = 2000;
// A first render can include loading the voice model.
const POLL_TIMEOUT_MS = 120000;

const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** Follows one scratch preview job in the queue until it ends. */
export async function waitForScratchRender(jobId: string, isCancelled: () => boolean): Promise<ScratchRenderOutcome> {
  const startedAt = Date.now();
  while (Date.now() - startedAt <= POLL_TIMEOUT_MS) {
    await wait(POLL_INTERVAL_MS);
    if (isCancelled()) return 'cancelled';
    let status: string | undefined;
    try {
      const queue = await api.getProcessingQueue();
      status = Array.isArray(queue) ? queue.find((item) => item?.id === jobId)?.status : undefined;
    } catch {
      status = undefined;
    }
    if (isCancelled()) return 'cancelled';
    if (status === 'done') return 'done';
    if (status === 'failed' || status === 'cancelled') return 'failed';
  }
  return 'timeout';
}
