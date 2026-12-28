import { defineScene } from '../scenePlayer/playScene';

export const addEngine = defineScene({
  id: 'add-engine',
  title: 'Add an engine',
  startAt: '/engines',
  steps: [
    { caption: 'Engines make the speech. More are listed below.', target: '[data-testid="registry-row-tts_elevenlabs"]' },
    { caption: 'Get one.', target: 'button[aria-label="Get ElevenLabs"]', act: 'click', waitFor: '[role="dialog"]' },
    { caption: 'Read what it is, then install it.', target: 'button:text("Install Plugin")', act: 'click', waitFor: '[data-testid="engine-row-elevenlabs"]' },
    { caption: 'It needs your ElevenLabs key. Open the engine.', target: '[data-testid="engine-row-elevenlabs"] .engine-row__toggle', act: 'click', waitFor: '#setting-elevenlabs_api_key' },
    { caption: 'Paste the key. It is hidden as you type.', target: '#setting-elevenlabs_api_key', act: 'type', text: 'sample-key-not-real' },
    { caption: 'Save it.', target: 'button:text("Save Settings")', act: 'click', waitFor: '[data-testid="engine-status-elevenlabs"]:text("Ready")' },
    { caption: 'The engine is ready for your voices.', target: '[data-testid="engine-status-elevenlabs"]' },
  ],
});
