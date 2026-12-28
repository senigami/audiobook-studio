import { defineScene } from '../scenePlayer/playScene';

export const cloudVoice = defineScene({
  id: 'cloud-voice',
  title: 'Use a cloud voice',
  startAt: '/voices',
  setup: (server) => {
    server.handle('POST', '/api/engines/confirm/tts_elevenlabs');
    server.handle('PUT', '/api/engines/elevenlabs/settings', { elevenlabs_api_key: 'sample-key-not-real' });
  },
  steps: [
    { caption: 'With a cloud engine installed, start a new voice.', target: 'button:text("New voice")', act: 'click', waitFor: '[role="dialog"] select' },
    { caption: 'Name the voice.', target: '[role="dialog"] input[type="text"], [role="dialog"] input:not([type])', act: 'type', text: 'Harbour Guide' },
    { caption: 'Choose the cloud engine.', target: '[role="dialog"] select', act: 'type', text: 'elevenlabs' },
    { caption: 'Pick one of its ready-made voices.', target: '[role="dialog"] [role="option"]', act: 'click' },
    { caption: 'Create it.', target: 'button:text("Create Voice")', act: 'click', waitFor: 'button[aria-label^="Harbour Guide,"][aria-label*="ElevenLabs"]' },
    { caption: 'The cloud voice is in your list.', target: 'button[aria-label^="Harbour Guide,"]', act: 'click' },
  ],
});
