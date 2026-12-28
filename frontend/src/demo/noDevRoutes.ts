/** Public-build stand-in for app/runtimeDebug.ts: the internal progress and event pages stay out of the bundle. */
import type { getDevRoutes as FullDevRoutes } from '@/app/runtimeDebug';

export const getDevRoutes: typeof FullDevRoutes = () => [];
