import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve('src');

const read = (extension: RegExp) =>
  readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter((file) => extension.test(file))
    .map((file) => readFileSync(join(SRC, file), 'utf8'))
    .join('\n');

const names = (text: string, pattern: RegExp) => new Set(Array.from(text.matchAll(pattern), (m) => m[1]));

describe('button classes', () => {
  // A class with no rule leaves the browser's own button, which has black text in dark mode.
  it('has a CSS rule for every btn- class', () => {
    const used = names(read(/\.tsx?$/), /(?<=['"`\s])(btn-[a-z-]+)(?=['"`\s])/g);
    const defined = names(read(/\.css$/), /\.(btn-[a-z-]+)/g);

    expect(used.size).toBeGreaterThan(3);
    expect([...used].filter((name) => !defined.has(name))).toEqual([]);
  });
});
