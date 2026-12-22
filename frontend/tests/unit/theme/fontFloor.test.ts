import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// #321 / design-system.md: no text is smaller than --type-micro (0.6875rem, 11px).
const FLOOR_PX = 11;
const SRC = path.resolve(process.cwd(), 'src');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return /\.(ts|tsx|css)$/.test(entry.name) ? [full] : [];
  });
}

// The value of a CSS `font-size:` declaration, or of a JSX `fontSize:` property
// (up to the next `prop:` or the closing brace, so ternaries are included).
const CSS_FONT_SIZE = /font-size\s*:\s*([^;}\n]+)/g;
const JSX_FONT_SIZE = /fontSize\s*:\s*(.+?)(?=,\s*[A-Za-z_$]+\s*:|\s*}|$)/g;
const LENGTH = /(\d*\.?\d+)(rem|px)\b/g;
// A bare number in a JSX style (React reads it as px): `fontSize: 10` or `c ? 9 : 12`.
const BARE_NUMBER = /(?:^|[?:]\s*)(\d+(?:\.\d+)?)(?=\s*(?:$|[:?]))/g;

function sizesBelowFloor(line: string): number[] {
  const values: string[] = [];
  for (const m of line.matchAll(CSS_FONT_SIZE)) values.push(m[1]);
  for (const m of line.matchAll(JSX_FONT_SIZE)) values.push(m[1]);
  const px: number[] = [];
  for (const value of values) {
    for (const m of value.matchAll(LENGTH)) px.push(Number(m[1]) * (m[2] === 'rem' ? 16 : 1));
    for (const m of value.trim().matchAll(BARE_NUMBER)) px.push(Number(m[1]));
  }
  return px.filter(v => v < FLOOR_PX);
}

describe('font size floor', () => {
  it('flags the shapes the sweep fixed', () => {
    expect(sizesBelowFloor('  font-size: 0.65rem;')).toEqual([10.4]);
    expect(sizesBelowFloor("<span style={{ fontSize: compact ? '0.65rem' : '0.75rem', color: x }}>")).toEqual([10.4]);
    expect(sizesBelowFloor('<span style={{ fontSize: 9.5, fontWeight: 600 }}>')).toEqual([9.5]);
    expect(sizesBelowFloor("fontSize: 'var(--type-micro, 0.65rem)',")).toEqual([10.4]);
    expect(sizesBelowFloor('  font-size: 0.6875rem;')).toEqual([]);
    expect(sizesBelowFloor('<span style={{ fontSize: 11, lineHeight: 1 }}>')).toEqual([]);
  });

  it('no font size in src is below 0.6875rem', () => {
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        if (sizesBelowFloor(line).length > 0) offenders.push(`${path.relative(SRC, file)}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
