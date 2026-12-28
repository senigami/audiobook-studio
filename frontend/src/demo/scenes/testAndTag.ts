import { defineScene } from '../scenePlayer/playScene';

export const testAndTag = defineScene({
  id: 'test-and-tag',
  title: 'Test and tag a voice',
  startAt: '/voices',
  steps: [
    { caption: 'Pick the voice to check.', target: 'button[aria-label^="Old Tom,"]', act: 'click' },
    { caption: 'Open the menu for its voice setting.', target: 'button[aria-label="More actions for Old Tom, Default"]', act: 'click' },
    { caption: 'Rebuild runs a voice test and makes a fresh sample.', target: 'button:text("Rebuild")', act: 'click', holdMs: 4000 },
    { caption: 'Play it to check the voice.', target: 'button:text("Play sample")', act: 'click' },
    { caption: 'Describe it with your own tag.', target: 'input[aria-label="Add free tag"], input[placeholder="Add free tag"]', act: 'type', text: 'ferryman' },
    { caption: 'Add the tag.', target: 'input[aria-label="Add free tag"], input[placeholder="Add free tag"]', act: 'enter' },
    { caption: 'Save. The tag now helps you find this voice.', target: 'button:text("Save")', act: 'click', waitFor: 'button[aria-label="Remove tag ferryman"]' },
  ],
});
