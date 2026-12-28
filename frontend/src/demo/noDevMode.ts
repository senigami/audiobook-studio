/** Public-build stand-in for utils/devMode.ts: developer tools stay off, and the switch says so. */
export const STORAGE_KEY = 'studio-dev-mode';
export const isDevModeEnabled = (): boolean => false;
export const setDevModeEnabled = (): void => { window.dispatchEvent(new CustomEvent('demo-blocked-action')); };
export const subscribeDevMode = () => () => {};
export const useDevMode = (): boolean => false;
