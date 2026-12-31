import { defineScene } from '../scenePlayer/playScene';

export const pronunciation = defineScene({
  id: 'pronunciation',
  title: 'Teach a pronunciation',
  startAt: '/book/book-vale/pronunciation',
  steps: [
    { caption: 'Add a word the voices get wrong.', target: 'button:text("Add entry")', act: 'click', waitFor: 'input' },
    { caption: 'Type the word as it is written.', target: 'input[aria-label="New word"]', act: 'type', text: 'Vale' },
    { caption: 'Then type how it should sound.', target: 'input[aria-label="New respelling"]', act: 'type', text: 'Vayl' },
    { caption: 'Save it.', target: 'button:text("Add")', act: 'click', waitFor: 'button[aria-label="Edit pronunciation for Vale"]' },
    { caption: 'Every render of this book now says it your way.', target: '.lexicon-stage__entry:has(button[aria-label="Edit pronunciation for Vale"])' },
  ],
});
