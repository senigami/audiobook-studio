/**
 * Pictures and sound are asked for by `src`, which no fetch wrapper sees, so the
 * app's server addresses become addresses that work from any folder.
 */

import { addressOf, previewOf } from './clips';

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

const chapterSounds = new Map<string, string>();

/** A chapter's sound is its lines' clips joined, so it follows the cast and the words. */
export const joinChapter = async (chapterId: string, files: string[]) => {
  const parts = await Promise.all(files.map(async file => (await fetch(addressOf(file)!)).arrayBuffer()));
  if (parts.length) chapterSounds.set(chapterId, URL.createObjectURL(new Blob(parts, { type: 'audio/mpeg' })));
  else chapterSounds.delete(chapterId);
};

/** The address to put in the DOM for a path the real server would answer. */
export const sampleAsset = (url: string): string => {
  const base = import.meta.env.BASE_URL;
  if (url.startsWith('/logo.png')) return `${base}logo.png`;
  const icon = /^\/api\/voices\/([^/]+)\/icon/.exec(url);
  if (icon) return `${base}${ICONS[decodeURIComponent(icon[1])] ?? 'logo.png'}`;
  const line = /\/assets\/segment\?filename=([^&]+)/.exec(url);
  if (line) return addressOf(decodeURIComponent(line[1])) ?? '';
  const chapter = /\/chapters\/([^/]+)\/assets\/audio/.exec(url);
  if (chapter) return chapterSounds.get(chapter[1]) ?? '';
  const voice = /^\/out\/voices\/([^/]+)\/sample\.mp3/.exec(url);
  if (voice) return previewOf(decodeURIComponent(voice[1])) ?? sampleSound();
  if (/\.(wav|mp3|m4a|m4b)($|\?)/i.test(url)) return sampleSound();
  // Anything else (a download, an API page) has nowhere to go without a server.
  return '#';
};
