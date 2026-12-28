import { defineScene } from '../scenePlayer/playScene';

export const castChapter = defineScene({
  id: 'cast-chapter',
  title: 'Cast a chapter',
  startAt: '/book/book-vale/chapter/ch-vale-2',
  steps: [
    { caption: 'Open Cast.', target: '[data-testid="mode-switch"] button:text("Cast")', act: 'click', waitFor: '[data-testid="cast-row-char-mara"]' },
    { caption: 'Mara and Tom are already in this book. Open that list.', target: 'summary:text("Also in this book (2)")', act: 'click' },
    { caption: 'Pick Mara.', target: '[data-testid="cast-row-char-mara"] button:not([aria-label])', act: 'click' },
    { caption: 'Click a line she speaks. It takes her colour.', target: '[data-testid="script-span-seg-vale-2-02"]', act: 'click', waitFor: '[data-testid="script-span-seg-vale-2-02"].is-assigned[style*="#c02a55"]' },
    { caption: 'Now pick Tom.', target: '[data-testid="cast-row-char-tom"] button:not([aria-label])', act: 'click' },
    { caption: 'And click his line.', target: '[data-testid="script-span-seg-vale-2-04"]', act: 'click', waitFor: '[data-testid="script-span-seg-vale-2-04"].is-assigned[style*="#1e4fd8"]' },
    { caption: 'Each voice has its own colour.', target: '[data-testid="script-span-seg-vale-2-04"]' },
  ],
});
