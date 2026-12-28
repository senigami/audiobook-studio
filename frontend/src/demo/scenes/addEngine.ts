import { defineScene } from '../scenePlayer/playScene';

export const addEngine = defineScene({
  id: 'add-engine',
  title: 'Add an engine',
  startAt: '/engines',
  steps: [
    { caption: 'Engines make the speech. More are listed below.', target: '[data-testid="registry-row-tts_elevenlabs"]' },
    { caption: 'Get one.', target: 'button[aria-label="Get ElevenLabs"]', act: 'click', waitFor: '[role="dialog"]' },
    { caption: 'Read what it is, then install it.', target: 'button:text("Install Plugin")', act: 'click', waitFor: '[data-testid="engine-row-elevenlabs"]' },
    { caption: 'The new engine is ready for your voices.', target: '[data-testid="engine-row-elevenlabs"]' },
  ],
});
