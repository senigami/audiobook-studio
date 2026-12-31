import { defineScene } from '../scenePlayer/playScene';

export const failedLine = defineScene({
  id: 'failed-line',
  title: 'When a line fails',
  startAt: '/book/book-vale/chapter/ch-vale-4',
  steps: [
    { caption: 'The editor says how many lines failed, and why.', target: '[data-testid="failed-lines-banner"] strong' },
    { caption: 'Retry renders only the failed line.', target: '[data-testid="failed-lines-retry"]', act: 'click', waitFor: 'body:not(:has([data-testid="failed-lines-banner"]))' },
    { caption: 'The line is rendered, and the failed-line notice is gone.', target: '[data-testid="status-bar"]' },
  ],
});
