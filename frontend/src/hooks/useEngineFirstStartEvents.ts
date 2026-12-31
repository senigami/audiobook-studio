import { useEffect } from 'react';
import { subscribeStudioSocketMessages } from '@/store/studioSocketBus';
import { ENGINES_CHANGED_EVENT } from '@/utils/engineEvents';

/**
 * The server says an engine's first check changed; screens that hold an engine
 * list fetch it again. The message is only a nudge, the fetch is the truth.
 */
export function useEngineFirstStartEvents(): void {
  useEffect(() => subscribeStudioSocketMessages((data) => {
    const details = data?.topic === 'system.events' ? data.payload?.details : null;
    if (details?.kind === 'engine_first_start' && details.version === 1) {
      window.dispatchEvent(new Event(ENGINES_CHANGED_EVENT));
    }
  }), []);
}
