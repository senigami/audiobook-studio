import type { StatusCapsuleTone } from '@/components/ui/StatusCapsule';
import type { TtsEngine } from '@/types';
import { canTurnOn } from '@/utils/engineVerification';

/**
 * One sentence-case status for an engine row's capsule (M5). Driven by the
 * engine's own status and verification fields, never by its id.
 */
export function engineStatusCapsule(
  engine: Pick<TtsEngine, 'status' | 'verified' | 'enabled' | 'first_start'>,
): { label: string; tone: StatusCapsuleTone } {
  if (engine.first_start?.state === 'checking') return { label: 'Getting ready', tone: 'neutral' };
  if (engine.first_start?.state === 'failed') return { label: 'Check failed', tone: 'error' };
  switch (engine.status) {
    case 'ready':
      return engine.verified ? { label: 'Ready', tone: 'success' } : { label: 'Not checked', tone: 'warning' };
    case 'unverified':
      // On and unusable until verified again (the notice above the list says why).
      return engine.enabled ? { label: 'Needs verification', tone: 'warning' } : { label: 'Not checked', tone: 'warning' };
    case 'needs_setup':
      return { label: 'Needs setup', tone: 'warning' };
    case 'invalid_config':
      return { label: 'Settings invalid', tone: 'error' };
    case 'not_loaded':
      return { label: 'Not loaded', tone: 'neutral' };
    default: {
      const words = String(engine.status || 'unknown').replace(/_/g, ' ');
      return { label: words.charAt(0).toUpperCase() + words.slice(1), tone: 'neutral' };
    }
  }
}

/** Delegation-only engines (Mixed) hand every line to another engine, so they never speak alone. */
export function isDelegationOnly(engine: Pick<TtsEngine, 'behavior'>): boolean {
  const features = engine.behavior?.features;
  return Array.isArray(features) && features.includes('delegation_only');
}

export interface NoEngineSummary {
  detail: string;
  /** The one engine to turn on, when there is a clear pick. */
  fix: TtsEngine | null;
  /** The fix has to verify the engine first (it was never checked), then turn it on. */
  verifyFirst: boolean;
}

/** Prefer an engine that runs on this computer: it needs no account. */
function pick(engines: TtsEngine[]): TtsEngine | null {
  return engines.find((engine) => !engine.cloud) ?? engines[0] ?? null;
}

/**
 * "No engine is on" (M5): null while any engine that speaks is on. The fix
 * is an engine that can be turned on now, else one that only needs checking
 * first (status `unverified`), preferring one that runs on this computer. A
 * delegation-only engine is never the fix: it cannot speak by itself.
 */
export function summarizeNoEngine(engines: TtsEngine[]): NoEngineSummary | null {
  const speakers = engines.filter((engine) => !isDelegationOnly(engine));
  if (speakers.some((engine) => engine.enabled)) return null;
  const ready = pick(speakers.filter(canTurnOn));
  const fix = ready ?? pick(speakers.filter((engine) => engine.status === 'unverified'));
  const lead = "Voices can't speak until one engine is on.";
  if (!fix) {
    return {
      detail: speakers.length === 0
        ? `${lead} Add one from the list below.`
        : `${lead} Finish setting one up below, then turn it on.`,
      fix: null,
      verifyFirst: false,
    };
  }
  const name = fix.display_name || fix.engine_id;
  return {
    detail: fix.cloud
      ? `${lead} ${name} needs an account with its provider.`
      : `${lead} ${name} runs on this computer and needs no account.`,
    fix,
    verifyFirst: !ready,
  };
}
