import { defineScene } from '../scenePlayer/playScene';

export const addBook = defineScene({
  id: 'add-book',
  title: 'Add a book and chapters',
  startAt: '/library',
  steps: [
    { caption: 'Start a new book from the Library.', target: 'button:text("New book")', act: 'click', waitFor: 'input[placeholder="Book title"]' },
    { caption: 'Give it a title.', target: 'input[placeholder="Book title"]', act: 'type', text: 'The Ferry House' },
    { caption: 'Create the book. It opens ready for chapters.', target: 'button[type="submit"]', act: 'click', waitFor: '[role="tab"]:text("Contents")' },
    { caption: 'Open Contents to add its chapters.', target: '[role="tab"]:text("Contents")', act: 'click' },
    { caption: 'Add the first chapter.', target: 'button:text("+ New chapter")', act: 'click', waitFor: '#add-chapter-title-input' },
    { caption: 'Name it.', target: '#add-chapter-title-input', act: 'type', text: 'The Last Crossing' },
    { caption: 'Create it. It opens ready for your text.', target: 'button[type="submit"]', act: 'click', waitFor: '[data-testid="mode-switch"]' },
    { caption: 'Go back to Contents.', target: 'button[aria-label="Back to Contents"]', act: 'click' },
    { caption: 'The chapter is in the list.', target: 'button[aria-label="Open The Last Crossing"]' },
  ],
});
