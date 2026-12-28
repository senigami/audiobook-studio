import { describe, expect, it } from 'vitest';
import { scenes } from '@/demo/scenes/library';
import { isBookStage } from '@/pages/Book/lib/stages';
import { parsePage, type Block, type Inline } from '@/help/parseMarkdown';
import { toc } from '@/help/toc';
import { topicForScreen } from '@/help/topicForScreen';

const sources = import.meta.glob<string>('../../../src/help/pages/*/*.md', { query: '?raw', import: 'default', eager: true });
const byId = new Map(Object.entries(sources).map(([path, source]) => [path.split('/pages/')[1].slice(0, -3), source]));
const listed = toc.flatMap(group => group.pages);

/** Parsed here, one test each, so a bad page is named with its line. */
const parsed = () => [...byId].map(([id, source]) => ({ id, ...parsePage(source, `${id}.md`) }));

const links = (node: unknown): string[] => {
  if (Array.isArray(node)) return node.flatMap(links);
  if (!node || typeof node !== 'object') return [];
  const item = node as Inline | Block;
  const own = typeof item === 'object' && item.type === 'link' ? [item.href] : [];
  return [...own, ...Object.values(node).flatMap(links)];
};

const scenesOn = (id: string) => parsed().find(page => page.id === id)!.blocks
  .flatMap(block => (block.type === 'scene' ? [block.id] : []));

describe('Help pages and their contents', () => {
  it('lists every page exactly once', () => {
    expect([...listed].sort()).toEqual([...byId.keys()].sort());
    expect(new Set(listed).size).toBe(listed.length);
  });

  it('parses every page', () => {
    expect(() => parsed()).not.toThrow();
  });

  it('links only to pages that exist', () => {
    const missing = parsed().flatMap(page => links([page.summary, page.blocks])
      .filter(href => !href.startsWith('https://') && !byId.has(href))
      .map(href => `${page.id} -> ${href}`));
    expect(missing).toEqual([]);
  });

  it('names only screens the app can open', () => {
    const screens = ['/library', '/voices', '/queue', '/settings', '/engines', '/integrations'];
    const bad = parsed().filter(({ screen }) => screen !== null && !screens.includes(screen)
      && screen !== 'chapter' && screen !== 'book' && !(screen.startsWith('book/') && isBookStage(screen.slice(5))));
    expect(bad.map(page => `${page.id}: ${page.screen}`)).toEqual([]);
  });

  it('shows only scenes that exist', () => {
    const known = new Set(scenes.map(scene => scene.id));
    const unknown = [...byId.keys()].flatMap(scenesOn).filter(id => !known.has(id));
    expect(unknown).toEqual([]);
  });

  it('places every scene on a page about its task', () => {
    const home: Record<string, string> = {
      'add-book': 'user-guide/project-library',
      'import-manuscript': 'user-guide/chapters-tab',
      'voice-from-samples': 'user-guide/voice-lab',
      'cloud-voice': 'engines/voxtral',
      'test-and-tag': 'user-guide/voice-tags-icons',
      'choose-voices': 'user-guide/characters-tab',
      'cast-chapter': 'user-guide/chapter-editor',
      'render-chapter': 'getting-started/quick-tour',
      'queue-control': 'user-guide/processing-queue',
      'fix-line': 'user-guide/chapter-editor',
      'failed-line': 'user-guide/troubleshooting',
      pronunciation: 'user-guide/project-workspace',
      publish: 'user-guide/assemblies-tab',
      'add-engine': 'user-guide/settings',
    };
    expect(Object.keys(home).sort()).toEqual(scenes.map(scene => scene.id).sort());
    for (const [scene, id] of Object.entries(home)) expect(scenesOn(id), scene).toContain(scene);
  });

  it('sends every screen to a page that exists', () => {
    const paths = ['/library', '/project/p', '/chapter/c', '/voices', '/queue', '/activity', '/engines', '/integrations',
      '/settings/about', '/book/b', '/book/b/book', '/book/b/contents', '/book/b/cast', '/book/b/pronunciation',
      '/book/b/publish', '/book/b/backups', '/book/b/chapter/c'];
    for (const path of paths) expect(byId.has(topicForScreen(path)!), path).toBe(true);
    expect(topicForScreen('/')).toBeNull();
    expect(topicForScreen('/help')).toBeNull();
  });
});
