import { requestHomeDataRefresh } from '@/utils/homeDataRefresh';
import type { VoiceChoice } from './AddVoiceSheet';

/**
 * The speaker profile a voice choice paints with. A library voice already has
 * one. An engine stock voice is first added to the library the same way the
 * Voices page does it (create the voice, set its engine, save the stock voice
 * id), so it can be cast, previewed and rendered like any other voice.
 */
export async function ensureProfileForVoice(voice: VoiceChoice): Promise<string> {
  if (voice.kind === 'library') return voice.profileName;

  const created = await fetch('/api/speakers', { method: 'POST', body: new URLSearchParams({ name: voice.name }) });
  if (!created.ok) throw new Error(`Could not add ${voice.name} to the library`);
  const data = await created.json();
  // The server may store the profile under another name (the name was taken).
  const profileName: string = data.profile_name || voice.name;
  const speakerId: string | undefined = data.speaker_id || data.id;

  try {
    const engine = await fetch(`/api/speaker-profiles/${encodeURIComponent(profileName)}/engine`, {
      method: 'POST',
      body: new URLSearchParams({ engine: voice.engineId }),
    });
    if (!engine.ok) throw new Error(`Could not set the engine for ${voice.name}`);

    const asset = await fetch(`/api/speaker-profiles/${encodeURIComponent(profileName)}/voice-asset-id`, {
      method: 'POST',
      body: new URLSearchParams({ voice_id: voice.voiceId }),
    });
    if (!asset.ok) throw new Error(`Could not save the chosen voice for ${voice.name}`);
  } catch (error) {
    try {
      const cleanup = await fetch(`/api/speaker-profiles/${encodeURIComponent(profileName)}`, { method: 'DELETE' });
      if (!cleanup.ok) throw new Error('Profile cleanup failed');
      // The speaker row would otherwise stay behind with no profile.
      if (speakerId) {
        const speakerCleanup = await fetch(`/api/speakers/${encodeURIComponent(speakerId)}`, { method: 'DELETE' });
        if (!speakerCleanup.ok) throw new Error('Speaker cleanup failed');
      }
    } catch {
      throw new Error(`${error instanceof Error ? error.message : String(error)}; could not remove the incomplete voice ${profileName}`);
    }
    throw error;
  }
  // The voice lists read the shell's shared data; reload it so the new voice shows.
  requestHomeDataRefresh();
  return profileName;
}
