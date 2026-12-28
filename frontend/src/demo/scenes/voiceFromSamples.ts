import { defineScene } from '../scenePlayer/playScene';

export const voiceFromSamples = defineScene({
  id: 'voice-from-samples',
  title: 'Make a voice from samples',
  startAt: '/voices',
  steps: [
    { caption: 'Start a new voice.', target: 'button:text("New voice")', act: 'click', waitFor: '[role="dialog"] input' },
    { caption: 'Name the voice.', target: '[role="dialog"] input[type="text"], [role="dialog"] input:not([type])', act: 'type', text: 'Ferry Keeper' },
    { caption: 'Choose the engine that will learn it.', target: '[role="dialog"] select', act: 'type', text: 'xtts' },
    { caption: 'Add a recording of the voice.', target: '[role="dialog"] .voice-dropzone', to: '#voice-upload-input', act: 'type', text: 'sample' },
    { caption: 'Create it.', target: 'button:text("Create Voice")', act: 'click', waitFor: 'button[aria-label^="Ferry Keeper,"]' },
    { caption: 'The new voice is in your list.', target: 'button[aria-label^="Ferry Keeper,"]', act: 'click', waitFor: 'button[aria-label="Samples, 1 recording"]' },
    { caption: 'Its recording is saved with it.', target: 'button[aria-label="Samples, 1 recording"]' },
  ],
});
