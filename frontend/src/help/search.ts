import { topics, type HelpTopic } from './pages';

/** Every word has to be somewhere in the page. A title match ranks first, then summary and headings. */
export const searchTopics = (query: string): HelpTopic[] => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const has = (text: string) => words.every(word => text.toLowerCase().includes(word));
  return [...topics.values()]
    .flatMap(topic => {
      const lead = [topic.title, topic.summaryText, ...topic.headings].join('\n');
      const rank = has(topic.title) ? 0 : has(lead) ? 1 : has(`${lead}\n${topic.text}`) ? 2 : null;
      return rank === null ? [] : [{ topic, rank }];
    })
    // Stable, so pages of equal rank keep the order of the contents.
    .sort((a, b) => a.rank - b.rank)
    .map(found => found.topic);
};
