/**
 * LibraryBookCard playback and menu wiring (moved from the ProjectCard test
 * when the Library grid card was rebuilt for M2, issue 536).
 *
 * Covers:
 *  - The More menu: "Open" reuses the card's open handler, "Book details"
 *    opens the Book stage, "Delete" passes the id and name.
 *  - The hover play button drives chapter-by-chapter continuous playback
 *    (playBookContinuous) from the book's rendered chapters, is disabled
 *    with "Nothing rendered yet" when nothing is rendered (never a silent
 *    redirect to Publish), and pauses or resumes when this book is loaded.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock the playerBus boundary (audio owner): R2, mock only the boundary.
vi.mock('@/store/playerBus', () => ({
    usePlayerBus: vi.fn(() => ({ scope: null, audioUrl: null, bookId: null, playing: false })),
    play: vi.fn(),
    pause: vi.fn(),
}));

// Mock the bookContinuousPlayback boundary, but keep the real
// buildChapterQueue implementation via importActual (R2: mock only the
// true external boundary; buildChapterQueue is pure logic worth exercising
// for real).
vi.mock('@/store/bookContinuousPlayback', async () => {
    const actual = await vi.importActual<typeof import('@/store/bookContinuousPlayback')>(
        '@/store/bookContinuousPlayback',
    );
    return {
        ...actual,
        playBookContinuous: vi.fn(),
        useAutoSaveResumePosition: vi.fn(),
    };
});

// Mock ActionMenu so we can assert on `items` without portal/DOM complexity
// (same pattern as VoiceCatalogCard.test.tsx).
vi.mock('@/components/ui/ActionMenu', () => ({
    ActionMenu: ({ items, entityLabel }: { entityLabel?: string; items?: Array<{ label?: string; onClick?: () => void; isDestructive?: boolean }> }) => (
        <div data-testid="action-menu" data-entity-label={entityLabel}>
            {items?.map((item, i) => (
                <button
                    key={i}
                    data-testid={`menu-item-${item.label}`}
                    onClick={item.onClick}
                    data-destructive={item.isDestructive ? 'true' : undefined}
                >
                    {item.label}
                </button>
            ))}
        </div>
    ),
}));

// Mock the API boundary used to discover a project's rendered chapters.
vi.mock('@/api', () => ({
    api: {
        fetchChapters: vi.fn(),
    },
}));

import { LibraryBookCard } from '@/pages/ProjectLibrary/components/LibraryBookCard';
import { usePlayerBus, pause, play } from '@/store/playerBus';
import { playBookContinuous, useAutoSaveResumePosition, buildChapterQueue } from '@/store/bookContinuousPlayback';
import { api } from '@/api';
import type { Project, Chapter } from '@/types';

const project: Project = {
    id: 'proj-1',
    name: 'The Whispering Vale',
    series: null,
    series_position: null,
    author: 'E. Holloway',
    speaker_profile_name: null,
    cover_image_path: null,
    description: null,
    created_at: 0,
    updated_at: 0,
};

function makeChapter(overrides: Partial<Chapter> = {}): Chapter {
    return {
        id: 'ch-1',
        project_id: 'proj-1',
        title: 'Chapter One',
        text_content: '',
        speaker_profile_name: null,
        sort_order: 0,
        audio_status: 'done',
        audio_file_path: 'ch-1.wav',
        text_last_modified: null,
        audio_generated_at: null,
        char_count: 0,
        word_count: 0,
        sent_count: 0,
        predicted_audio_length: 0,
        audio_length_seconds: 0,
        ...overrides,
    };
}

const baseProps = {
    project,
    isHovered: true,
    onHover: vi.fn(),
    onOpen: vi.fn(),
    onOpenDetails: vi.fn(),
    onDelete: vi.fn(),
};

describe('LibraryBookCard playback and menu', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (usePlayerBus as ReturnType<typeof vi.fn>).mockReturnValue({ scope: null, audioUrl: null, bookId: null, playing: false });
        (api.fetchChapters as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    });

    // -------------------------------------------------------------------
    // Action menu: Open, Book details, Delete
    // -------------------------------------------------------------------

    it('names the card in its overflow menu: "More actions for <book>" (#501)', async () => {
        render(<LibraryBookCard {...baseProps} />);
        await waitFor(() => expect(api.fetchChapters).toHaveBeenCalled());
        expect(screen.getByTestId('action-menu')).toHaveAttribute('data-entity-label', 'The Whispering Vale');
    });

    it('"Open" reuses the same navigation as clicking the cover', async () => {
        render(<LibraryBookCard {...baseProps} />);
        await waitFor(() => expect(api.fetchChapters).toHaveBeenCalled());
        fireEvent.click(screen.getByTestId('menu-item-Open'));
        expect(baseProps.onOpen).toHaveBeenCalledWith('proj-1');
        fireEvent.click(screen.getByRole('button', { name: 'Open The Whispering Vale' }));
        expect(baseProps.onOpen).toHaveBeenCalledTimes(2);
    });

    it('"Book details" opens the book details, not the book', async () => {
        render(<LibraryBookCard {...baseProps} />);
        await waitFor(() => expect(api.fetchChapters).toHaveBeenCalled());
        fireEvent.click(screen.getByTestId('menu-item-Book details'));
        expect(baseProps.onOpenDetails).toHaveBeenCalledWith('proj-1');
        expect(baseProps.onOpen).not.toHaveBeenCalled();
    });

    it('"Delete" calls onDelete with the project id and name, unchanged', async () => {
        render(<LibraryBookCard {...baseProps} />);
        await waitFor(() => expect(api.fetchChapters).toHaveBeenCalled());
        fireEvent.click(screen.getByTestId('menu-item-Delete'));
        expect(baseProps.onDelete).toHaveBeenCalledWith('proj-1', 'The Whispering Vale');
    });

    // -------------------------------------------------------------------
    // Hover-play overlay
    // -------------------------------------------------------------------

    it('shows a disabled play control with a "Nothing rendered yet" tooltip when no chapter has rendered audio', async () => {
        (api.fetchChapters as ReturnType<typeof vi.fn>).mockResolvedValue([
            makeChapter({ audio_file_path: null }),
        ]);
        render(<LibraryBookCard {...baseProps} />);

        const btn = await screen.findByRole('button', { name: /play the whispering vale/i });
        expect(btn).toBeDisabled();
        expect(btn).toHaveAttribute('title', 'Nothing rendered yet');
    });

    it('plays chapter-by-chapter via playBookContinuous with the built queue when a chapter has rendered audio', async () => {
        const chapters = [
            makeChapter({ id: 'ch-1', title: 'Chapter One', audio_file_path: 'ch-1.wav' }),
            makeChapter({ id: 'ch-2', title: 'Chapter Two', sort_order: 1, audio_file_path: null }),
        ];
        (api.fetchChapters as ReturnType<typeof vi.fn>).mockResolvedValue(chapters);
        render(<LibraryBookCard {...baseProps} />);

        const btn = await screen.findByRole('button', { name: /play the whispering vale/i });
        expect(btn).not.toBeDisabled();

        fireEvent.click(btn);

        expect(playBookContinuous).toHaveBeenCalledWith(
            'proj-1',
            'The Whispering Vale',
            buildChapterQueue(chapters),
        );
    });

    it('calls useAutoSaveResumePosition with the project id and built queue', async () => {
        const chapters = [makeChapter({ id: 'ch-1', audio_file_path: 'ch-1.wav' })];
        (api.fetchChapters as ReturnType<typeof vi.fn>).mockResolvedValue(chapters);
        render(<LibraryBookCard {...baseProps} />);

        await waitFor(() => expect(api.fetchChapters).toHaveBeenCalled());
        await waitFor(() => {
            expect(useAutoSaveResumePosition).toHaveBeenLastCalledWith('proj-1', buildChapterQueue(chapters));
        });
    });

    it('pauses when this book is the one playing, instead of starting it again', async () => {
        (usePlayerBus as ReturnType<typeof vi.fn>).mockReturnValue({
            scope: 'chapter',
            audioUrl: '/api/projects/proj-1/chapters/ch-2/assets/audio?filename=ch-2.wav',
            bookId: 'proj-1',
            playing: true,
        });
        const chapters = [makeChapter({ id: 'ch-1', audio_file_path: 'ch-1.wav' })];
        (api.fetchChapters as ReturnType<typeof vi.fn>).mockResolvedValue(chapters);
        render(<LibraryBookCard {...baseProps} />);

        const btn = await screen.findByRole('button', { name: 'Pause The Whispering Vale' });
        fireEvent.click(btn);

        expect(pause).toHaveBeenCalledTimes(1);
        expect(playBookContinuous).not.toHaveBeenCalled();
    });

    it('resumes when this book is loaded but paused', async () => {
        (usePlayerBus as ReturnType<typeof vi.fn>).mockReturnValue({
            scope: 'chapter',
            audioUrl: '/api/projects/proj-1/chapters/ch-1/assets/audio?filename=ch-1.wav',
            bookId: 'proj-1',
            playing: false,
        });
        (api.fetchChapters as ReturnType<typeof vi.fn>).mockResolvedValue([makeChapter({ id: 'ch-1', audio_file_path: 'ch-1.wav' })]);
        render(<LibraryBookCard {...baseProps} />);

        fireEvent.click(await screen.findByRole('button', { name: 'Play The Whispering Vale' }));

        expect(play).toHaveBeenCalledTimes(1);
        expect(playBookContinuous).not.toHaveBeenCalled();
    });

    it('clicking the play overlay never navigates the card (no bait-and-switch to Publish/details)', async () => {
        (api.fetchChapters as ReturnType<typeof vi.fn>).mockResolvedValue([
            makeChapter({ id: 'ch-1', audio_file_path: 'ch-1.wav' }),
        ]);
        render(<LibraryBookCard {...baseProps} />);

        const btn = await screen.findByRole('button', { name: /play the whispering vale/i });
        fireEvent.click(btn);

        expect(baseProps.onOpen).not.toHaveBeenCalled();
        expect(baseProps.onOpenDetails).not.toHaveBeenCalled();
    });
});
