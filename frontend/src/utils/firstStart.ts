import type { TtsEngine } from '@/types';

/**
 * The engine whose first check is running, else the one whose check failed.
 * Read from the engine entry's own field, never from its id.
 */
export function firstStartEngine(engines: TtsEngine[] | undefined): TtsEngine | null {
  const list = engines ?? [];
  return list.find((e) => e.first_start?.state === 'checking')
    ?? list.find((e) => e.first_start?.state === 'failed')
    ?? null;
}

/**
 * The engine to explain a silent default voice with, when its first check is why.
 * A voice that names no engine waits on whichever one is getting ready.
 */
export function voiceFirstStartEngine(
  voice: { enabled: boolean; engineId: string | null },
  engines: TtsEngine[] | undefined,
): TtsEngine | null {
  if (voice.enabled) return null;
  if (!voice.engineId) return firstStartEngine(engines);
  const engine = engines?.find((e) => e.engine_id === voice.engineId);
  return engine?.first_start ? engine : null;
}

/** "about 1.8 GB" from the engine's declared download, or null when it declares none. */
export function downloadSizeText(engine: Pick<TtsEngine, 'resource'>): string | null {
  const megabytes = engine.resource?.download_mb;
  if (typeof megabytes !== 'number' || !(megabytes > 0)) return null;
  return `about ${(megabytes / 1000).toFixed(1)} GB`;
}

/** A secret the engine cannot work without (its API key) is still empty. */
function isMissingKey(engine: TtsEngine): boolean {
  const properties: Record<string, { secret?: boolean }> = engine.settings_schema?.properties ?? {};
  const declared: unknown[] = engine.behavior?.required_settings ?? [];
  const required = new Set<unknown>([
    ...(engine.settings_schema?.required ?? []),
    ...declared.map((item) => (typeof item === 'string' ? item : (item as { name?: string })?.name)),
  ]);
  return Object.entries(properties).some(
    ([key, property]) => property?.secret === true && required.has(key) && !engine.current_settings?.[key],
  );
}

/**
 * The few words saying why a voice on this engine can't be used. Empty while
 * the engine's first check runs: one line covers the whole list then.
 */
export function unusableVoiceWord(engine: TtsEngine | undefined): string {
  if (!engine) return 'Not installed';
  if (engine.first_start?.state === 'checking') return '';
  if (engine.first_start?.state === 'failed') return 'Check failed';
  if (!engine.enabled) return 'Engine off';
  if (engine.status === 'needs_setup' && isMissingKey(engine)) return 'Needs a key';
  return 'Needs setup';
}
