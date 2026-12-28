/** Public-build stand-in for demoExtras.ts: no internal stages, stage index or styleguide. */
import type React from 'react';
import type { demoStages as FullStages } from './demoExtras';
import type { DemoTimeline } from './scenes/types';

export const demoStages: typeof FullStages = [];
export const demoTimeline: DemoTimeline = { scenes: [], totalMs: 0 };
export const StyleguidePage: React.ComponentType | null = null;
export const StageIndex: React.ComponentType | null = null;
