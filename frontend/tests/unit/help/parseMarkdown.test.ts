import { describe, expect, it } from 'vitest';
import { blockText, parsePage } from '@/help/parseMarkdown';

const page = (body: string) => parsePage(`---\ntitle: T\nsummary: A **short** one.\n---\n\n${body}\n`, 'a/b.md');

describe('the Help Markdown subset', () => {
  it('reads every supported block', () => {
    const { blocks, screen } = page([
      '![Cast a chapter](scene:cast-chapter)',
      '> At a glance\n> - one\n> - two',
      '## Head\n### Small',
      'Press *New **book*** then `a*b` \\* [go](a/b) [out](https://example.com).',
      '1. first\n2. second',
      '```\n<raw> **kept**\n```',
      '| K | V |\n|---|---|\n| `a|b` | x \\| y |',
      '> Heads up\n> Careful.',
    ].join('\n\n'));
    expect(screen).toBeNull();
    expect(blocks.map(block => block.type)).toEqual(
      ['scene', 'callout', 'heading', 'heading', 'paragraph', 'list', 'code', 'table', 'callout'],
    );
    expect(blockText(blocks)).toEqual([
      'At a glance', 'one', 'two', 'Head', 'Small', 'Press New book then a*b * go out.', 'first', 'second',
      '<raw> **kept**', 'K', 'V', 'a|b', 'x | y', 'Heads up', 'Careful.',
    ]);
  });

  it.each([
    ['# Too big', 6],
    ['ok\n\n<br>', 8],
    ['text <span>x</span>', 6],
    ['_emphasis_', 6],
    ['- a\n  - nested', 7],
    ['* star list', 6],
    ['> a plain quote', 6],
    ['![picture](a.png)', 6],
    ['[bad](../up)', 6],
    ['[script](javascript:x)', 6],
    ['an **open one', 6],
    ['an open `one', 6],
    ['---', 6],
    ['| a |\n| b |', 7],
    ['| a |\n|---|\n| b | c |', 8],
    ['```\nnever closed', 6],
    ['> Tip\n> ## no headings here', 7],
  ])('refuses %j, naming the file and line', (body, line) => {
    expect(() => page(body)).toThrow(new RegExp(`^a/b\\.md:${line}: `));
  });

  it('needs a title and a summary', () => {
    expect(() => parsePage('---\ntitle: T\n---\n', 'a/b.md')).toThrow(/title and summary/);
    expect(() => parsePage('---\ntitle: T\nauthor: x\n---\n', 'a/b.md')).toThrow(/^a\/b\.md:3: /);
  });
});
