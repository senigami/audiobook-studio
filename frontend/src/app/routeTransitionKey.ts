/**
 * The key of the page fade between routes. Choosing a voice changes the URL
 * (/voices to /voices/:id) but stays on one page, so every /voices path
 * shares a key: a new key would remount the page and end its Undo windows.
 */
export function routeTransitionKey(pathname: string): string {
  if (pathname === '/voices' || pathname.startsWith('/voices/')) return '/voices';
  return pathname;
}
