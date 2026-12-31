// @vitest-environment node
import { RuleTester } from 'eslint';
import { describe, it } from 'vitest';
import rule from '../../../eslint-rules/no-sync-query-after-fire-event.js';

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { ecmaVersion: 2022, sourceType: 'module' } });
const wrap = (body: string) => `async function t() {\n${body}\n}`;

tester.run('no-sync-query-after-fire-event', rule as any, {
  valid: [
    wrap(`fireEvent.click(btn);\nexpect(await screen.findByText('Saved')).toBeTruthy();`),
    wrap(`fireEvent.click(btn);\nawait waitFor(() => expect(screen.getByText('Saved')).toBeTruthy());`),
    wrap(`fireEvent.click(btn);\nexpect(onSave).toHaveBeenCalled();`),
    wrap(`const el = screen.getByText('Saved');\nfireEvent.click(el);`),
  ],
  invalid: [
    { code: wrap(`fireEvent.click(btn);\nexpect(screen.getByText('Saved')).toBeTruthy();`), errors: [{ messageId: 'syncQuery' }] },
    { code: wrap(`fireEvent.change(input, {});\nfireEvent.click(within(form).getByRole('button'));`), errors: [{ messageId: 'syncQuery' }] },
    { code: wrap(`fireEvent.keyDown(el, {});\nconst rows = screen.getAllByRole('row');`), errors: [{ messageId: 'syncQuery' }] },
    { code: `switch (x) { case 1: fireEvent.click(b); screen.getByText('y'); }`, errors: [{ messageId: 'syncQuery' }] },
  ],
});
