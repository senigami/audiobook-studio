import { emitToast } from '@/utils/toast';

/** fetch that rejects on a non-2xx answer, so a refused save is a failure. */
export async function fetchOk(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, init);
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res;
}

/** Red toast for a failed save: what failed, what still holds, and Try again. */
export function emitSaveFailed(message: string, detail: string, retry?: () => void, key?: string): void {
  emitToast(message, retry ? { label: 'Try again', onClick: retry } : undefined, { tone: 'error', detail, ...(key ? { key } : {}) });
}
