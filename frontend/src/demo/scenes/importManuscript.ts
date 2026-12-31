import { defineScene } from '../scenePlayer/playScene';

export const importManuscript = defineScene({
  id: 'import-manuscript',
  title: 'Bring in a manuscript',
  startAt: '/book/book-vale/contents',
  steps: [
    { caption: 'Drop a manuscript here, or browse for a file.', target: 'button[aria-label="Import manuscript, browse or drop files"]' },
    { caption: 'Studio reads the file you choose.', target: 'button[aria-label="Import manuscript, browse or drop files"]', to: 'input[aria-label="Import manuscript file"]', act: 'type', text: 'The ferry left at dusk. "Hold on," said Tom.', waitFor: 'button[aria-label="Open The Ferry"]' },
    { caption: 'The manuscript is now a chapter.', target: '.chapter-table__row:has(button[aria-label="Open The Ferry"])' },
  ],
});
