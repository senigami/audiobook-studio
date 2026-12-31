import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const FRONTEND = process.cwd();
const allowlist: string[] = JSON.parse(
  fs.readFileSync(path.join(FRONTEND, 'demo-public-allowlist.json'), 'utf8'),
);

describe('demo public allowlist', () => {
  it('lists only files that exist in frontend/public', () => {
    const missing = allowlist.filter(rel => !fs.existsSync(path.join(FRONTEND, 'public', rel)));
    expect(missing).toEqual([]);
  });
});
