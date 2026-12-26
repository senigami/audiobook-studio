import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { snapOffsetForServer } from '@/pages/ChapterEditor/components/ScriptView';

// Frontend half of the shared snap parity fixture (#433). The backend half is
// tests/domain/test_snap_parity_fixture.py; both read the same JSON.
interface ParityCase {
  name: string;
  text: string;
  offset: number;
  boundary: 'start' | 'end';
  expected: number;
  expected_js?: number;
}

const fixture = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), '..', 'tests', 'fixtures', 'snap_parity.json'), 'utf8'),
) as { fixture_version: number; cases: ParityCase[] };

// The DOM reports UTF-16 indices; the fixture counts code points.
const utf16Index = (text: string, codePoints: number) => Array.from(text).slice(0, codePoints).join('').length;

describe('snap parity fixture', () => {
  it('is a version this test understands', () => {
    expect(fixture.fixture_version).toBe(1);
  });

  it.each(fixture.cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    expect(snapOffsetForServer(c.text, utf16Index(c.text, c.offset), c.boundary)).toBe(c.expected_js ?? c.expected);
  });
});
