import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve('src/pages/Activity/components/NeedsAttention.css'), 'utf8');
const rule = (selector: string) => css.match(new RegExp(`\\${selector} \\{([^}]*)\\}`))?.[1] ?? '';

// jsdom lays nothing out, so the approved mockup's measures are pinned at the rules.
describe('Needs attention spacing', () => {
  it('keeps the approved row height, left edge and gap', () => {
    expect(rule('.needs-attention__row')).toContain('justify-content: flex-start');
    expect(rule('.needs-attention__row')).toContain('min-height: 4.75rem');
    expect(rule('.needs-attention')).toContain('margin-bottom');
  });
});
