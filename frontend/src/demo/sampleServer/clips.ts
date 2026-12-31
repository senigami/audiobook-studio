/** The demo's recorded sound: its own lines, in its own voices (scripts/record_demo_audio.py). */

import clips from './audio/clips.json';

const FORMAT_VERSION = 1;
if (clips.version !== FORMAT_VERSION) {
  throw new Error(`Demo clips have version ${clips.version}, expected ${FORMAT_VERSION}`);
}

export interface Clip { file: string; seconds: number }

const NARRATOR = 'Warm Narrator';
const addresses = import.meta.glob<string>('./audio/*.mp3', { eager: true, query: '?url', import: 'default' });
const byVoice = clips.voices as Record<string, Record<string, Clip>>;

export const addressOf = (file: string): string | undefined => addresses[`./audio/${file}`];

/** The recording of a line as it reads and is cast now; none for changed words or an added voice. */
export const clipOf = (line: any): Clip | undefined => {
  const voice = line.speaker_profile_name || line.character_speaker_profile_name || NARRATOR;
  return byVoice[voice]?.[String(line.text_content).trim()];
};

/** What a rendered line without a recording points at: it reads as rendered, and Play says why it is silent. */
export const NO_SOUND = 'not-recorded.mp3';

export const soundOf = (line: any): string => clipOf(line)?.file ?? NO_SOUND;

export const previewOf = (voice: string): string | undefined =>
  addressOf(`${voice.toLowerCase().replaceAll(' ', '-')}-sample.mp3`);
