import { defineScene } from '../scenePlayer/playScene';

export const renderChapter = defineScene({
  id: 'render-chapter',
  title: 'Render and watch progress',
  startAt: '/book/book-vale/chapter/ch-vale-2',
  steps: [
    { caption: 'Render the chapter.', target: '[data-testid="render-chapter"]', act: 'click' },
    { caption: 'Studio renders it line by line.', target: '[data-testid="status-bar"]', holdMs: 3000 },
    { caption: 'Go back to Contents.', target: 'button[aria-label="Back to Contents"]', act: 'click' },
    { caption: 'When it is done, the chapter has a play button.', target: '[data-testid="chapter-table-play-btn-ch-vale-2"]' },
  ],
});
