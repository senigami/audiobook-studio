import type { TtsEngine } from '@/types';

/**
 * An engine that is switched on but cannot be used until it is verified again
 * (it lost its saved verification, or was never verified). The app-wide
 * banner and the Engines page both use this one rule so they never disagree.
 */
export function needsVerification(engine: Pick<TtsEngine, 'enabled' | 'status'>): boolean {
  return Boolean(engine.enabled) && engine.status === 'unverified';
}

/**
 * Why the engine needs verifying, when the server said. The TTS Server puts a
 * lost verification's reason (updated, requirements or settings changed) in
 * `verification_error`; `health_message` is only set for setup problems.
 */
export function verificationReason(engine: Pick<TtsEngine, 'health_message' | 'verification_error'>): string | null {
  return engine.health_message || engine.verification_error || null;
}

/**
 * Whether an installed engine that is off may be turned on now: the same rule
 * as its switch on the Engines pane. Voices and the Engines pane both use it.
 */
export function canTurnOn(engine: Pick<TtsEngine, 'enabled' | 'can_enable' | 'status'>): boolean {
  return !engine.enabled && (engine.can_enable ?? engine.status === 'ready');
}

/**
 * Said while a verification waits on a model load (`model_warm` false, #586).
 * The engine row, the Verify now banner and the "No engine is on" callout all
 * show this one line (#622).
 */
export const MODEL_LOADING_NOTE = 'Loading the voice model, this can take about a minute.';

/** True when verifying this engine first has to load its model. */
export function verifyLoadsModel(engine: Pick<TtsEngine, 'model_warm'> | null | undefined): boolean {
  return engine?.model_warm === false;
}
