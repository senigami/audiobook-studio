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
  voice: { enabled: boolean; engineId: string | null; missing?: boolean },
  engines: TtsEngine[] | undefined,
): TtsEngine | null {
  // A voice that is gone needs another voice, not patience.
  if (voice.enabled || voice.missing) return null;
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
  // A plugin's manifest can hold any shape here; the server treats a non-list as empty.
  const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  const required = new Set<unknown>([
    ...list(engine.settings_schema?.required),
    ...list(engine.behavior?.required_settings).map((item) => (typeof item === 'string' ? item : (item as { name?: string })?.name)),
  ]);
  return Object.entries(properties).some(
    ([key, property]) => property?.secret === true && required.has(key) && !engine.current_settings?.[key],
  );
}

/**
 * The engine that speaks for a voice. A voice that names none uses one that is
 * on, else the one still on its first check, else the first listed.
 */
export function voiceEngineEntry(engineId: string | null | undefined, engines: TtsEngine[] | undefined): TtsEngine | undefined {
  if (engineId) return engines?.find((e) => e.engine_id === engineId);
  return engines?.find((e) => e.enabled && e.status === 'ready') ?? firstStartEngine(engines) ?? engines?.[0];
}

/** The one sentence for an engine still on its first check; null for every other case. */
export function firstStartReason(engine: TtsEngine | null | undefined): string | null {
  if (engine?.first_start?.state === 'checking') return `${engine.display_name} is getting ready. Voices turn on by themselves.`;
  if (engine?.first_start?.state === 'failed') return `${engine.display_name} couldn't get ready. Voices can't speak yet.`;
  return null;
}

/** One sentence for a wait or a missing key; null when the engine is just off, not set up, or fine. */
export function engineWaitReason(engine: TtsEngine | null | undefined): string | null {
  const waiting = firstStartReason(engine);
  if (waiting || !engine) return waiting;
  if (engine.enabled && engine.status === 'ready') return null;
  return isMissingKey(engine) ? `${engine.display_name} needs a key. Add it on the Engines page.` : null;
}

/**
 * The few words saying why a voice on this engine can't be used. A missing key
 * comes before "off", since the engine cannot be turned on without it.
 */
export function unusableVoiceWord(engine: TtsEngine | undefined): string {
  if (!engine) return 'Not installed';
  if (engine.first_start?.state === 'checking') return 'Getting ready';
  if (engine.first_start?.state === 'failed') return 'Check failed';
  if (isMissingKey(engine)) return 'Needs a key';
  if (!engine.enabled) return 'Engine off';
  return 'Needs setup';
}
