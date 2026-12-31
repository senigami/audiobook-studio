import { describe, expect, it } from 'vitest';
import type { TtsEngine } from '@/types';
import { engineStatusCapsule, summarizeNoEngine } from '@/pages/Engines/components/engineStatus';

const engine = (over: Partial<TtsEngine>): TtsEngine =>
  ({
    engine_id: 'e', display_name: 'E', status: 'ready', verified: true, enabled: false, version: '1.0.0',
    local: true, cloud: false, network: false, languages: ['en'], capabilities: [], resource: {},
    author: '', homepage: '', can_enable: true, settings_schema: { properties: {} }, current_settings: {},
    ...over,
  }) as TtsEngine;

const mixed = engine({ engine_id: 'mixed', display_name: 'Mixed', behavior: { features: ['delegation_only'] } as TtsEngine['behavior'] });

describe('engineStatusCapsule', () => {
  it.each([
    [{ status: 'ready', verified: true }, 'Ready', 'success'],
    [{ status: 'ready', verified: false }, 'Not checked', 'warning'],
    [{ status: 'unverified', enabled: false }, 'Not checked', 'warning'],
    [{ status: 'unverified', enabled: true }, 'Needs verification', 'warning'],
    [{ status: 'needs_setup' }, 'Needs setup', 'warning'],
    [{ status: 'invalid_config' }, 'Settings invalid', 'error'],
    [{ status: 'not_loaded' }, 'Not loaded', 'neutral'],
    [{ status: 'something_new' }, 'Something new', 'neutral'],
  ] as const)('reads %o as %s', (over, label, tone) => {
    expect(engineStatusCapsule(engine(over as Partial<TtsEngine>))).toEqual({ label, tone });
  });
});

describe('summarizeNoEngine', () => {
  it('is null while an engine that speaks is on', () => {
    expect(summarizeNoEngine([mixed, engine({ enabled: true })])).toBeNull();
  });

  it('does not count an enabled delegation-only engine as on', () => {
    const summary = summarizeNoEngine([{ ...mixed, enabled: true }, engine({ display_name: 'XTTS' })]);
    expect(summary?.fix?.display_name).toBe('XTTS');
  });

  it('prefers an engine that runs on this computer and can be turned on now', () => {
    const cloud = engine({ engine_id: 'c', display_name: 'Cloudy', cloud: true, local: false });
    const local = engine({ engine_id: 'l', display_name: 'Local' });
    const summary = summarizeNoEngine([cloud, local]);
    expect(summary).toEqual({
      fix: local,
      verifyFirst: false,
      detail: "Voices can't speak until one engine is on. Local runs on this computer and needs no account.",
    });
  });

  it('offers to check an unchecked engine first when none can be turned on yet', () => {
    const unchecked = engine({ display_name: 'XTTS', status: 'unverified', verified: false, can_enable: false });
    const summary = summarizeNoEngine([mixed, unchecked]);
    expect(summary?.fix).toBe(unchecked);
    expect(summary?.verifyFirst).toBe(true);
  });

  it('says a cloud fix needs an account', () => {
    const cloud = engine({ display_name: 'Cloudy', cloud: true, local: false });
    expect(summarizeNoEngine([cloud])?.detail).toBe(
      "Voices can't speak until one engine is on. Cloudy needs an account with its provider.",
    );
  });

  it('has no fix when nothing can be turned on or checked', () => {
    const setup = engine({ status: 'needs_setup', can_enable: false });
    expect(summarizeNoEngine([setup])).toEqual({
      fix: null,
      verifyFirst: false,
      detail: "Voices can't speak until one engine is on. Finish setting one up below, then turn it on.",
    });
    expect(summarizeNoEngine([mixed])?.detail).toBe(
      "Voices can't speak until one engine is on. Add one from the list below.",
    );
  });
});
