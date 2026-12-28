import { defineScene } from '../scenePlayer/playScene';

export const publish = defineScene({
  id: 'publish',
  title: 'Publish the audiobook',
  startAt: '/book/book-vale/publish',
  steps: [
    { caption: 'Assemble the rendered chapters into one audiobook.', target: 'button:text("Assemble Project")', act: 'click' },
    { caption: 'Rendered chapters are already chosen. Confirm.', target: 'button:text("Confirm Assembly")', act: 'click' },
    { caption: 'The new audiobook file appears here.', target: 'button[aria-label="Download The Whispering Vale (new).m4b"]' },
  ],
});
