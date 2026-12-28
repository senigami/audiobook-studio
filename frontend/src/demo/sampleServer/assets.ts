/**
 * Pictures and sound are asked for by `src`, which no fetch wrapper sees, so the
 * app's server addresses become addresses that work from any folder.
 */

const ICONS: Record<string, string> = {
  'spk-warm-narrator': 'demo-voice-raster/warm-narrator.png',
  'spk-mara-bright': 'demo-voice-silhouettes/light-fairy.svg',
  'spk-old-tom': 'demo-voice-silhouettes/senior.svg',
};

const SERVER_PATH = /^\/(api|out|projects)\/|^\/logo\.png$/;

export const isServerPath = (url: string): boolean => SERVER_PATH.test(url);

/** A short quiet tone, built once. */
const tone = (): string => {
  const samples = 8000;
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => [...value].forEach((c, i) => { bytes[at + i] = c.charCodeAt(0); });
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 8000, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, 'data');
  view.setUint32(40, samples, true);
  for (let i = 0; i < samples; i++) bytes[44 + i] = 128 + Math.round(12 * Math.sin(i / 6));
  return `data:audio/wav;base64,${btoa(String.fromCharCode(...bytes))}`;
};

let sound: string | null = null;
export const sampleSound = (): string => (sound ??= tone());

/** The address to put in the DOM for a path the real server would answer. */
export const sampleAsset = (url: string): string => {
  const base = import.meta.env.BASE_URL;
  if (url.startsWith('/logo.png')) return `${base}logo.png`;
  const icon = /^\/api\/voices\/([^/]+)\/icon/.exec(url);
  if (icon) return `${base}${ICONS[decodeURIComponent(icon[1])] ?? 'logo.png'}`;
  if (/\.(wav|mp3|m4a|m4b)($|\?)|\/assets\/(audio|segment)/i.test(url)) return sampleSound();
  // Anything else (a download, an API page) has nowhere to go without a server.
  return '#';
};
