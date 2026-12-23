import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

// The generated cover for a book with no image puts its title over a
// gradient. The title must stay readable (WCAG AA, 4.5:1) against both
// gradient stops in both themes. Reads the real stylesheets, so a token or
// rule change that breaks contrast fails here.

const SRC = resolve(__dirname, '../../../../src');
const tokens = readFileSync(resolve(SRC, 'theme/tokens.css'), 'utf8');
const pageCss = readFileSync(resolve(SRC, 'pages/ProjectLibrary/ProjectLibraryPage.css'), 'utf8');

function block(css: string, selectorStart: string): string {
    const start = css.indexOf(selectorStart);
    if (start < 0) throw new Error(`no block ${selectorStart}`);
    const open = css.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < css.length; i++) {
        if (css[i] === '{') depth++;
        if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i);
    }
    throw new Error(`unclosed block ${selectorStart}`);
}

const themes = {
    // Anchored at a line start: the file's header comment names both selectors.
    light: block(tokens, '\n:root,'),
    dark: block(tokens, '\n[data-theme="dark"] {'),
};

function tokenValue(theme: keyof typeof themes, name: string): string {
    // Dark overrides fall back to the light (:root) value when not redefined.
    for (const body of theme === 'dark' ? [themes.dark, themes.light] : [themes.light]) {
        const match = body.match(new RegExp(`${name.replace(/-/g, '\\-')}\\s*:\\s*([^;]+);`));
        if (match) {
            const value = match[1].trim();
            const ref = value.match(/^var\((--[\w-]+)\)$/);
            return ref ? tokenValue(theme, ref[1]) : value;
        }
    }
    throw new Error(`token ${name} not found for ${theme}`);
}

function luminance(hex: string): number {
    const h = hex.replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const [r, g, b] = [0, 2, 4].map((i) => {
        const c = parseInt(full.slice(i, i + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

const placeholderRule = block(pageCss, '.library-book__cover-placeholder {');
const textToken = placeholderRule.match(/(?:^|\n)\s*color:\s*var\((--[\w-]+)\)/)?.[1];

describe('Library placeholder cover title contrast', () => {
    it('colours the title with a token', () => {
        expect(textToken).toBeTruthy();
    });

    for (const theme of ['light', 'dark'] as const) {
        it(`reads at 4.5:1 or better on both gradient stops in ${theme}`, () => {
            const text = tokenValue(theme, textToken!);
            for (const stop of ['--cover-placeholder-from', '--cover-placeholder-to']) {
                expect(contrast(text, tokenValue(theme, stop)), `${theme} ${stop}`).toBeGreaterThanOrEqual(4.5);
            }
        });
    }
});
