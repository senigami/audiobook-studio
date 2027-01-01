import { describe, expect, it } from 'vitest';

import { buildNavModel, getActiveBookId, getActiveNavId } from '@/app/layout/navData';

describe('navData', () => {
  it('puts Library, Voices and Queue under Studio and the settings panes under Settings', () => {
    const model = buildNavModel(false);
    expect(model.top.map((group) => group.label)).toEqual(['Studio']);
    expect(model.top[0].items.map((item) => item.label)).toEqual(['Library', 'Voices', 'Queue']);
    expect(model.bottom.map((group) => group.label)).toEqual(['Settings']);
    expect(model.bottom[0].items.map((item) => [item.label, item.path])).toEqual([
      ['General', '/settings'],
      ['Engines', '/engines'],
      ['Outside apps', '/integrations'],
      ['Insights', '/settings/insights'],
      ['About', '/settings/about'],
      ['Help', '/help'],
    ]);
    // No "Activity" destination: the Queue page took its place.
    const labels = [...model.top, ...model.bottom].flatMap((group) => group.items.map((item) => item.label));
    expect(labels).not.toContain('Activity');
  });

  it('opens the queue slide-out from the Queue item, with /queue as its page', () => {
    const queue = buildNavModel(false).top[0].items.find((item) => item.id === 'queue');
    expect(queue).toMatchObject({ path: '/queue', badge: 'queue', opensQueueDrawer: true });
  });

  it('includes the developer group and Developer pane only when dev mode is enabled', () => {
    expect(buildNavModel(false).bottom.map((group) => group.id)).toEqual(['settings']);
    expect(buildNavModel(true).bottom.map((group) => group.id)).toEqual(['developer', 'settings']);
    const devSettings = buildNavModel(true).bottom[1].items.map((item) => item.label);
    expect(devSettings).toEqual(['General', 'Engines', 'Outside apps', 'Insights', 'About', 'Developer', 'Help']);
    expect(buildNavModel(false).bottom[0].items.map((item) => item.label)).not.toContain('Developer');
  });

  it.each([
    ['/', ''],
    ['/library', 'library'],
    ['/project/abc', 'library'],
    ['/chapter/abc', 'library'],
    // Inside a book the book's Recent books row is the selection, not Library.
    ['/book/future-title', ''],
    ['/book/abc/contents', ''],
    ['/voices', 'voices'],
    ['/voices/search', 'voices'],
    ['/queue', 'queue'],
    ['/activity', 'queue'],
    ['/engines', 'engines'],
    ['/integrations', 'integrations'],
    ['/settings', 'general'],
    ['/settings/general', 'general'],
    ['/settings/insights', 'insights'],
    ['/settings/about', 'about'],
    ['/settings/developer', 'developer-settings'],
    ['/help', 'help'],
    ['/help/user-guide/voice-lab', 'help'],
    ['/progress-test', 'progress-test'],
    ['/event-stream', 'event-stream'],
    ['/unknown', 'library'],
  ])('maps %s to %s', (pathname, expected) => {
    expect(getActiveNavId(pathname)).toBe(expected);
  });

  it('reads the book id from book routes only', () => {
    expect(getActiveBookId('/book/abc/contents')).toBe('abc');
    expect(getActiveBookId('/book/abc/chapter/c1')).toBe('abc');
    expect(getActiveBookId('/library')).toBeNull();
  });

  it('decodes the book id and survives a malformed escape', () => {
    expect(getActiveBookId('/book/a%20b/contents')).toBe('a b');
    expect(getActiveBookId('/book/%zz/contents')).toBe('%zz');
  });
});
