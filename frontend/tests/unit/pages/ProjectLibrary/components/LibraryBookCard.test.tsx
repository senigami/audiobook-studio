import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LibraryBookCard } from '@/pages/ProjectLibrary/components/LibraryBookCard';
import type { Project } from '@/types';

const makeProject = (overrides: Partial<Project> = {}): Project => ({
    id: 'p1',
    name: 'The Lantern on Briar Hill',
    series: null,
    series_position: null,
    author: 'Audiobook Studio Demo',
    speaker_profile_name: null,
    cover_image_path: '/covers/lantern.png',
    description: null,
    created_at: 0,
    updated_at: 0,
    status: 'casting',
    chapter_count: 3,
    chapters_rendered_count: 1,
    ...overrides,
});

const renderCard = (project: Project, props: Partial<React.ComponentProps<typeof LibraryBookCard>> = {}) =>
    render(
        <LibraryBookCard
            project={project}
            isHovered={false}
            onHover={vi.fn()}
            onOpen={vi.fn()}
            onOpenDetails={vi.fn()}
            onDelete={vi.fn()}
            {...props}
        />,
    );

describe('LibraryBookCard (M2, #536)', () => {
    beforeEach(() => {
        global.fetch = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve([]) })) as any;
    });

    it('keeps the studio cover format: bleed, glass, vignette, then the whole cover centred', () => {
        const { container } = renderCard(makeProject());
        const cover = screen.getByRole('button', { name: 'Open The Lantern on Briar Hill' });

        const bleed = cover.querySelector('img.library-book__cover-bleed');
        const foreground = cover.querySelector('.library-book__cover-foreground-shell img.library-book__cover-foreground');
        expect(bleed).toHaveAttribute('src', '/covers/lantern.png');
        expect(foreground).toHaveAttribute('src', '/covers/lantern.png');
        expect(cover.querySelector('.library-book__cover-glass')).not.toBeNull();
        expect(cover.querySelector('.library-book__cover-vignette')).not.toBeNull();
        // Layer order: bleed under glass under vignette under the cover.
        const layers = Array.from(cover.children).map((el) => el.className);
        expect(layers).toEqual([
            'library-book__cover-bleed',
            'library-book__cover-glass',
            'library-book__cover-vignette',
            'library-book__cover-foreground-shell',
        ]);
        // No placeholder when there is a real cover.
        expect(container.querySelector('.library-book__cover-placeholder')).toBeNull();
    });

    it('draws a placeholder cover with the title when the book has no image', () => {
        renderCard(makeProject({ cover_image_path: null, name: 'The Hollow Crown' }));
        const cover = screen.getByRole('button', { name: 'Open The Hollow Crown' });
        expect(cover.querySelector('.library-book__cover-placeholder')).toHaveTextContent('The Hollow Crown');
        expect(cover.querySelector('img')).toBeNull();
    });

    it('shows title, author and a status capsule under the cover', () => {
        renderCard(makeProject());
        expect(screen.getByRole('heading', { level: 3, name: 'The Lantern on Briar Hill' })).toBeInTheDocument();
        expect(screen.getByText('Audiobook Studio Demo')).toBeInTheDocument();
        expect(screen.getByText('Casting')).toHaveAttribute('data-tone', 'warning');
    });

    it('says No author rather than leaving the line blank', () => {
        renderCard(makeProject({ author: null }));
        expect(screen.getByText('No author')).toBeInTheDocument();
    });

    it('opens the book from the cover and from the text under it', () => {
        const onOpen = vi.fn();
        renderCard(makeProject(), { onOpen });
        const cover = screen.getByRole('button', { name: 'Open The Lantern on Briar Hill' });
        const title = screen.getByRole('heading', { level: 3 });
        fireEvent.click(cover);
        fireEvent.click(title);
        expect(onOpen).toHaveBeenCalledTimes(2);
        expect(onOpen).toHaveBeenCalledWith('p1');
    });

    it('keyboard focus counts as hover, so the play and menu controls are reachable', () => {
        const onHover = vi.fn();
        renderCard(makeProject(), { onHover });
        fireEvent.focus(screen.getByRole('button', { name: 'Open The Lantern on Briar Hill' }));
        expect(onHover).toHaveBeenCalledWith('p1');
    });

    it('the More menu offers Open, Book details and Delete', async () => {
        const onOpenDetails = vi.fn();
        const onDelete = vi.fn();
        renderCard(makeProject(), { onOpenDetails, onDelete });
        fireEvent.click(screen.getByRole('button', { name: 'More actions for The Lantern on Briar Hill' }));
        const details = await screen.findByRole('button', { name: 'Book details' });
        expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
        fireEvent.click(details);
        expect(onOpenDetails).toHaveBeenCalledWith('p1');
        expect(onDelete).not.toHaveBeenCalled();
    });

    it('fetches chapters once when hovered and offers a disabled play when nothing is rendered', async () => {
        renderCard(makeProject(), { isHovered: true });
        const playButton = await screen.findByRole('button', { name: 'Play The Lantern on Briar Hill' });
        expect(playButton).toBeDisabled();
        expect(playButton).toHaveAttribute('title', 'Nothing rendered yet');
        expect(global.fetch).toHaveBeenCalledTimes(1);
    });
});
