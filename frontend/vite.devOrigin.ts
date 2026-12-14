/**
 * The dev server proxies /api to the backend under a different host:port, so the
 * browser's same-origin Origin header would no longer match the backend's Host.
 * Only an Origin equal to the dev server's own origin is rewritten; any other
 * Origin is forwarded untouched and the backend refuses it.
 */
export function rewriteDevOrigin(
  headers: Record<string, string | string[] | undefined>,
  backendTarget: string,
): void {
  const origin = headers.origin
  const host = headers.host
  if (typeof origin !== 'string' || typeof host !== 'string') return
  let originHost: string
  try {
    originHost = new URL(origin).host
  } catch {
    return
  }
  if (originHost.toLowerCase() === host.toLowerCase()) {
    headers.origin = new URL(backendTarget).origin
  }
}
