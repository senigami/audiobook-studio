import { defineScene } from '../scenePlayer/playScene';

export const queueControl = defineScene({
  id: 'queue-control',
  title: 'Pause, cancel and reorder',
  startAt: '/queue',
  setup: (server) => {
    // Under way when Pause is pressed, but never finished by then.
    server.setRenderPace(1500);
    server.handle('POST', '/api/generation/pause');
    for (const chapter of ['ch-vale-2', 'ch-vale-3']) {
      server.handle('POST', '/api/processing_queue', { project_id: 'book-vale', chapter_id: chapter });
    }
  },
  steps: [
    { caption: 'Two chapters are waiting. The queue is paused.', target: 'button:text("Resume Processing")' },
    { caption: 'Drag a chapter up to render it first.', target: '[aria-label="Drag to reorder The Long Stair"]', act: 'drag', to: '[aria-label="Drag to reorder Lantern Light"]', waitFor: '[data-testid="queue-item-job-new-2"] ~ [data-testid="queue-item-job-new-1"]' },
    { caption: 'Cancel one you do not need.', target: 'button[aria-label="Remove Lantern Light from queue"]', act: 'click', waitFor: 'body:not(:has([data-testid="queue-item-job-new-1"]))' },
    { caption: 'Start the queue again.', target: 'button:text("Resume Processing")', act: 'click', waitFor: 'button:text("Pause All Jobs")' },
    { caption: 'Pause holds the queue at any time.', target: 'button:text("Pause All Jobs")', act: 'click', waitFor: 'button:text("Resume Processing")' },
    // Long enough to watch the render finish.
    { caption: 'Resume to finish.', target: 'button:text("Resume Processing")', act: 'click', holdMs: 6500 },
  ],
});
