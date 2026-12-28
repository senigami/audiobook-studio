import { demoStages, StageIndex, StyleguidePage } from '@/demo/demoExtras';
import { scenes } from './scenes/library';

export type Route =
  | { page: 'app' }
  | { page: 'scene'; id: string }
  | { page: 'stage'; id: string }
  | { page: 'stages' }
  | { page: 'styleguide' };

/** `theme=light|dark` in the address, before or after the `#`, for a page that embeds a scene. */
export const themeFromAddress = ({ search, hash }: { search: string; hash: string }): 'light' | 'dark' | null => {
  const theme = new URLSearchParams(hash.split('?')[1] ?? '').get('theme') ?? new URLSearchParams(search).get('theme');
  return theme === 'light' || theme === 'dark' ? theme : null;
};

/** Addresses the public build does not know, old ones included, open the app. */
export const parseHash = (hash: string): Route => {
  const path = hash.replace(/^#/, '').split('?')[0];
  const [, kind, id] = path.split('/');
  if (kind === 'scene' && scenes.some(scene => scene.id === id)) return { page: 'scene', id };
  if (kind === 'stage' && demoStages.some(stage => stage.id === id)) return { page: 'stage', id };
  if (kind === 'stages' && StageIndex) return { page: 'stages' };
  if (kind === 'styleguide' && StyleguidePage) return { page: 'styleguide' };
  return { page: 'app' };
};
