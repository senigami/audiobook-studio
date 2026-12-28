import { describe, expect, it } from 'vitest';
import { parseHash } from '@/demo/route';
import { demoStages, StageIndex, StyleguidePage } from '@/demo/demoExtras.tour';

describe('demo addresses', () => {
  it('opens the demo for the retired tour address', () => {
    expect(parseHash('#/stage/site-mockup')).toEqual({ page: 'app' });
    expect(parseHash('#/stage/site-mockup?embed=1')).toEqual({ page: 'app' });
  });

  it('opens a scene by its id', () => {
    expect(parseHash('#/scene/add-book?embed=1')).toEqual({ page: 'scene', id: 'add-book' });
    expect(parseHash('#/scene/no-such-scene')).toEqual({ page: 'app' });
  });

  it('opens the handbook on its topic, or on none', () => {
    expect(parseHash('#/handbook/user-guide/voice-lab')).toEqual({ page: 'handbook', topic: 'user-guide/voice-lab' });
    expect(parseHash('#/handbook')).toEqual({ page: 'handbook', topic: null });
    expect(parseHash('#/handbook/')).toEqual({ page: 'handbook', topic: null });
    expect(parseHash('#/handbook/no/such')).toEqual({ page: 'handbook', topic: 'no/such' });
  });

  it('ships no internal page in the public build', () => {
    expect(demoStages).toEqual([]);
    expect(StageIndex).toBeNull();
    expect(StyleguidePage).toBeNull();
  });
});
