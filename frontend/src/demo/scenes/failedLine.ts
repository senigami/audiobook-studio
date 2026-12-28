import { defineScene } from '../scenePlayer/playScene';

export const failedLine = defineScene({
  id: 'failed-line',
  title: 'When a line fails',
  startAt: '/book/book-vale/contents',
  steps: [
    { caption: 'A red mark shows the chapter that failed.', target: 'button[aria-label="Open Rain on the Hill"]', act: 'click', waitFor: '[data-testid="render-chapter"]' },
    { caption: 'This chapter is marked with a render error.', target: '[data-testid="directors-console"]' },
    { caption: 'Render the chapter again.', target: '[data-testid="render-chapter"]', act: 'click', holdMs: 6500 },
    { caption: 'Go back to Contents.', target: 'button[aria-label="Back to Contents"]', act: 'click' },
    { caption: 'The chapter is rendered now.', target: '[data-testid="chapter-table-play-btn-ch-vale-4"]' },
  ],
});
