import { useCallback, useEffect, useRef, useState } from 'react';
import type { TtsEngine } from '@/types';
import { api, type EngineAccountUsage } from '@/api';

/** Below this share of the allowance left, the line warns. */
const LOW_SHARE = 0.1;

export type UsageLevel = 'ok' | 'low' | 'empty';

export interface UsageModel {
  phase: 'hidden' | 'loading' | 'ready' | 'failed';
  usage: EngineAccountUsage | null;
  refresh: () => void;
}

const reportsUsage = (engine: TtsEngine): boolean =>
  Boolean(engine.behavior?.features?.includes('account_usage')) && engine.status !== 'needs_setup';

export function usageLevel(usage: EngineAccountUsage): UsageLevel {
  if (usage.limit === null) return 'ok';
  const left = usage.limit - usage.used;
  if (left <= 0) return 'empty';
  return left / usage.limit < LOW_SHARE ? 'low' : 'ok';
}

/** "2,500 of 10,000 characters used · resets 14 January", or the used-up sentence. */
export function usageText(usage: EngineAccountUsage, locale?: string): string {
  const count = new Intl.NumberFormat(locale);
  const level = usageLevel(usage);
  const parts: string[] = [];
  if (level === 'empty') parts.push(`Your ${usage.unit} for this period are used up`);
  else if (usage.limit === null) parts.push(`${count.format(usage.used)} ${usage.unit} used`);
  else parts.push(`${level === 'low' ? 'Running low: ' : ''}${count.format(usage.used)} of ${count.format(usage.limit)} ${usage.unit} used`);
  if (usage.resets_at) {
    const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(new Date(usage.resets_at * 1000));
    parts.push(`resets ${day}`);
  }
  return parts.join(' · ');
}

/** Asks once when the row appears and again only when Refresh is pressed; nothing polls. */
export function useEngineUsage(engine: TtsEngine): UsageModel {
  const enabled = reportsUsage(engine);
  const engineId = engine.engine_id;
  const [state, setState] = useState<Pick<UsageModel, 'phase' | 'usage'>>({ phase: 'hidden', usage: null });
  const latest = useRef(0);

  const load = useCallback((refresh: boolean) => {
    const call = ++latest.current;
    setState(prev => ({ phase: prev.usage ? 'ready' : 'loading', usage: prev.usage }));
    api.fetchEngineUsage(engineId, refresh)
      .then((res) => {
        if (call !== latest.current) return;
        setState(res?.usage ? { phase: 'ready', usage: res.usage } : { phase: 'hidden', usage: null });
      })
      .catch((err: { status?: number }) => {
        if (call !== latest.current) return;
        // 404: the engine does not report usage after all, so the line stays away.
        setState({ phase: err?.status === 404 ? 'hidden' : 'failed', usage: null });
      });
  }, [engineId]);

  useEffect(() => {
    if (!enabled) {
      latest.current += 1;
      setState({ phase: 'hidden', usage: null });
      return;
    }
    load(false);
  }, [enabled, load]);

  return { ...state, refresh: () => load(true) };
}
