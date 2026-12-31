import { describe, it, expect } from 'vitest';
import { routeTransitionKey } from '@/app/routeTransitionKey';

describe('routeTransitionKey', () => {
    it('keeps one key for every /voices path, so choosing a voice does not remount the page (and end its Undo windows)', () => {
        expect(routeTransitionKey('/voices')).toBe('/voices');
        expect(routeTransitionKey('/voices/abc')).toBe('/voices');
        expect(routeTransitionKey('/voices/def')).toBe('/voices');
    });

    it('leaves other paths as they are', () => {
        expect(routeTransitionKey('/library')).toBe('/library');
        expect(routeTransitionKey('/voicesx')).toBe('/voicesx');
        expect(routeTransitionKey('/book/1/chapter/2')).toBe('/book/1/chapter/2');
    });
});
