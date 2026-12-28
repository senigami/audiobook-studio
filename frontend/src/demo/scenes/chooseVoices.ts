import { defineScene } from '../scenePlayer/playScene';

export const chooseVoices = defineScene({
  id: 'choose-voices',
  title: 'Choose the narrator and characters',
  startAt: '/book/book-vale/cast',
  steps: [
    { caption: 'The narrator reads everything that is not a character.', target: 'button[aria-label^="Narrator,"]', act: 'click', waitFor: '[role="option"]' },
    { caption: 'Pick a different narrator voice.', target: '[role="option"][aria-label^="Old Tom"]', act: 'click', waitFor: 'button[aria-label^="Narrator, Old Tom"]' },
    { caption: 'Add a character by name.', target: 'input[placeholder="e.g. Wizard, Captain..."]', act: 'type', text: 'Ferryman' },
    { caption: 'Add them to the cast.', target: 'button:text("Add")', act: 'click', waitFor: 'button[aria-label^="Ferryman,"]' },
    { caption: 'The new character can now be given a voice.', target: 'button[aria-label^="Ferryman,"]' },
  ],
});
