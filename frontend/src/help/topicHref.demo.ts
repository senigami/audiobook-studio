/**
 * The public demo runs Studio from memory, so a topic opened in a new tab has no
 * `/help` page to land on. It goes to the demo page's own handbook.
 */
export const topicHref = (page: string) => `#/handbook/${page}`;
