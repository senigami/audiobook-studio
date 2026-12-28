import { defineScene } from '../scenePlayer/playScene';

export const fixLine = defineScene({
  id: 'fix-line',
  title: 'Listen and fix a line',
  startAt: '/book/book-vale/chapter/ch-vale-1',
  steps: [
    { caption: 'Listen mode is where you hear the chapter.', target: '[data-testid="mode-switch"] button:text("Listen")', act: 'click', waitFor: '[data-testid="line-seg-vale-1-02"]' },
    { caption: 'Click a line to hear it.', target: '[data-testid="line-seg-vale-1-02"]', act: 'click' },
    { caption: 'To change the words, open Revise.', target: '[data-testid="mode-switch"] button:text("Revise")', act: 'click', waitFor: '[data-testid="revise-tool"]' },
    { caption: 'Click the line.', target: '[data-testid="line-seg-vale-1-02"]', act: 'click', waitFor: '[data-testid="revise-tool"] textarea' },
    { caption: 'Fix the words.', target: '[data-testid="revise-tool"] textarea', act: 'type', text: 'A pale light lay across the path. ' },
    { caption: 'Press Done. Only this line is rendered again.', target: '[data-testid="line-editor-seg-vale-1-02"] button:text("Done")', act: 'click', waitFor: '[data-testid="line-seg-vale-1-02"] .chapter-lines__text:text("A pale light lay across the path.")', holdMs: 3500 },
    { caption: 'Go back to Listen to hear the fix.', target: '[data-testid="mode-switch"] button:text("Listen")', act: 'click', waitFor: '[data-testid="line-seg-vale-1-02"]' },
  ],
});
