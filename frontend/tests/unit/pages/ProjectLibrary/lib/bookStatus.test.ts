import { describe, it, expect } from 'vitest';
import { getBookStatus } from '@/pages/ProjectLibrary/lib/bookStatus';

describe('getBookStatus (Library status capsule)', () => {
    it('says No chapters for an empty book, whatever the status', () => {
        expect(getBookStatus({ status: 'drafting', chapter_count: 0 })).toEqual({ tone: 'neutral', label: 'No chapters' });
    });

    it('maps the server status to a tone and a label', () => {
        expect(getBookStatus({ status: 'drafting', chapter_count: 2 })).toEqual({ tone: 'neutral', label: 'Drafting' });
        expect(getBookStatus({ status: 'casting', chapter_count: 3 })).toEqual({ tone: 'warning', label: 'Casting' });
        expect(getBookStatus({ status: 'rendered', chapter_count: 3 })).toEqual({ tone: 'success', label: 'Ready to publish' });
    });

    it('shows nothing when the server sent no status', () => {
        expect(getBookStatus({})).toBeNull();
    });
});
