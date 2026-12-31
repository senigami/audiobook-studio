import type { Project } from '@/types';
import type { StatusCapsuleTone } from '@/components/ui/StatusCapsule';

export interface BookStatus {
    tone: StatusCapsuleTone;
    label: string;
}

/**
 * The small tinted capsule under a book in the Library. Derived from the
 * server's status (app/db/projects.py::_derive_project_status) and chapter
 * count; nothing is guessed when the server sent no status.
 */
export function getBookStatus(project: Pick<Project, 'status' | 'chapter_count'>): BookStatus | null {
    if (project.chapter_count === 0) return { tone: 'neutral', label: 'No chapters' };
    switch (project.status) {
        case 'drafting':
            return { tone: 'neutral', label: 'Drafting' };
        case 'casting':
            return { tone: 'warning', label: 'Casting' };
        case 'rendered':
            return { tone: 'success', label: 'Ready to publish' };
        default:
            return null;
    }
}
