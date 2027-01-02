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

export interface AllowanceBarModel {
  /** Share of the allowance used, 0 to 100. */
  share: number;
  percent: string;
  /** Today's place between the period's start and its reset, 0 to 100; null when the period is not known. */
  today: number | null;
  label: string;
}

/** Null when the plan has no cap, so there is nothing to fill. */
export function allowanceBar(usage: EngineAccountUsage, now: number, locale?: string): AllowanceBarModel | null {
  if (usage.limit === null) return null;
  const level = usageLevel(usage);
  const share = level === 'empty' ? 100 : Math.floor((usage.used / usage.limit) * 100);
  const format = new Intl.NumberFormat(locale, { style: 'percent' });
  const percent = share === 0 && usage.used > 0 ? `<${format.format(0.01)}` : format.format(share / 100);
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' });
  const count = new Intl.NumberFormat(locale);
  const start = usage.period_starts_at ? usage.period_starts_at * 1000 : null;
  const end = usage.resets_at ? usage.resets_at * 1000 : null;
  const today = start && end && start <= now && now < end ? Math.round(((now - start) / (end - start)) * 100) : null;
  const state = level === 'empty' ? 'Used up. ' : level === 'low' ? 'Running low. ' : '';
  let label = `${state}Allowance: ${count.format(usage.used)} of ${count.format(usage.limit)} ${usage.unit} used, ${percent}.`;
  if (end) label += ` Resets ${day.format(end)}.`;
  if (today !== null && start) label += ` The period from ${day.format(start)} is ${format.format(today / 100)} over.`;
  return { share, percent, today, label };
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
