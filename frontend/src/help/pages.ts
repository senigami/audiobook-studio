/** Every Help page, parsed. Only the Help chunk imports this. */
import { blockText, inlineText, parsePage, type ParsedPage } from './parseMarkdown';
import { toc } from './toc';

export interface HelpTopic extends ParsedPage {
  id: string;
  group: string;
  summaryText: string;
  headings: string[];
  text: string;
}

const sources = import.meta.glob<string>('./pages/*/*.md', { query: '?raw', import: 'default', eager: true });

/** In the order of the table of contents. A Map, so an address can only ever name a real page. */
export const topics = new Map<string, HelpTopic>(toc.flatMap(group => group.pages.map(id => {
  const page = parsePage(sources[`./pages/${id}.md`], `${id}.md`);
  return [id, {
    ...page,
    id,
    group: group.title,
    summaryText: inlineText(page.summary),
    headings: page.blocks.flatMap(block => (block.type === 'heading' ? [inlineText(block.children)] : [])),
    text: blockText(page.blocks).join('\n'),
  }] as const;
})));

export const firstTopic = toc[0].pages[0];
