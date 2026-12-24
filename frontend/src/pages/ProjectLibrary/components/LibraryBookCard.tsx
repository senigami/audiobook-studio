import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, FolderOpen, Trash2, Play, Pause } from 'lucide-react';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { usePlayerBus, play, pause } from '@/store/playerBus';
import { buildChapterQueue, playBookContinuous, useAutoSaveResumePosition } from '@/store/bookContinuousPlayback';
import { api } from '@/api';
import type { Project, Chapter } from '@/types';
import { BookStatusCapsule } from './BookStatusCapsule';

interface LibraryBookCardProps {
    project: Project;
    isHovered: boolean;
    onHover: (id: string | null) => void;
    onOpen: (id: string) => void;
    onOpenDetails: (id: string) => void;
    onDelete: (id: string, name: string) => void;
}

/**
 * One book in the Library grid, as in Apple Books: the cover is the card,
 * with the title, author and a status capsule under it. The cover keeps the
 * studio's cover format (blurred bleed, glass highlight, vignette, then the
 * whole cover centred on top), so square and portrait covers both show in
 * full. Play and the More menu appear over the cover on hover or focus.
 */
export const LibraryBookCard: React.FC<LibraryBookCardProps> = ({
    project,
    isHovered,
    onHover,
    onOpen,
    onOpenDetails,
    onDelete,
}) => {
    // Lazily discover this book's rendered chapters so the hover play button
    // can drive chapter-by-chapter playback. Fetched once, the first time the
    // card is hovered or focused, never as an upfront fan-out on load.
    const [chapters, setChapters] = useState<Chapter[] | null>(null);
    const fetchedRef = useRef(false);
    const [menuOpen, setMenuOpen] = useState(false);

    useEffect(() => {
        if (!isHovered || fetchedRef.current) return;
        fetchedRef.current = true;
        api.fetchChapters(project.id)
            .then((data: Chapter[]) => setChapters(data || []))
            .catch(() => setChapters([]));
    }, [isHovered, project.id]);

    const queue = useMemo(() => buildChapterQueue(chapters ?? []), [chapters]);
    const playerBus = usePlayerBus();
    const isThisBookLoaded = playerBus.scope === 'chapter' && playerBus.bookId === project.id;
    const isThisBookPlaying = isThisBookLoaded && playerBus.playing;

    useAutoSaveResumePosition(project.id, queue);

    const handlePlayClick = (event: React.MouseEvent) => {
        event.stopPropagation();
        if (queue.length === 0) return;
        if (isThisBookLoaded) {
            if (isThisBookPlaying) {
                pause();
            } else {
                play();
            }
        } else {
            playBookContinuous(project.id, project.name, queue);
        }
    };

    const active = isHovered || menuOpen;
    const canPlay = queue.length > 0;

    return (
        <div
            className={`library-book${active ? ' library-book--active' : ''}`}
            data-testid={`library-book-${project.id}`}
            onMouseEnter={() => onHover(project.id)}
            onMouseLeave={() => onHover(null)}
            onFocus={() => onHover(project.id)}
            onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onHover(null);
            }}
        >
            <div className="library-book__cover-wrap">
                <button
                    type="button"
                    className="library-book__cover"
                    onClick={() => onOpen(project.id)}
                    aria-label={`Open ${project.name}`}
                >
                    {project.cover_image_path ? (
                        <>
                            {/* Blurred bleed behind the cover */}
                            <img className="library-book__cover-bleed" src={project.cover_image_path} alt="" />
                            {/* Glass highlight */}
                            <span className="library-book__cover-glass" aria-hidden="true" />
                            {/* Vignette */}
                            <span className="library-book__cover-vignette" aria-hidden="true" />
                            {/* The whole cover, centred */}
                            <span className="library-book__cover-foreground-shell" aria-hidden="true">
                                <img className="library-book__cover-foreground" src={project.cover_image_path} alt="" />
                            </span>
                        </>
                    ) : (
                        <span className="library-book__cover-placeholder" aria-hidden="true">
                            {project.name}
                        </span>
                    )}
                </button>

                <div className="library-book__menu">
                    <ActionMenu
                        entityLabel={project.name}
                        onOpenChange={setMenuOpen}
                        items={[
                            { label: 'Open', icon: FolderOpen, onClick: () => onOpen(project.id) },
                            { label: 'Book details', icon: BookOpen, onClick: () => onOpenDetails(project.id) },
                            { label: 'Delete', icon: Trash2, onClick: () => onDelete(project.id, project.name), isDestructive: true },
                        ]}
                    />
                </div>

                {/* A play button here must mean "play audio": when nothing is
                    rendered yet it renders disabled with a tooltip. */}
                {chapters !== null && (
                    <div className="library-book__play-layer">
                        <button
                            type="button"
                            className={`library-book__play${canPlay ? '' : ' library-book__play--disabled'}`}
                            onClick={handlePlayClick}
                            disabled={!canPlay}
                            aria-label={isThisBookPlaying ? `Pause ${project.name}` : `Play ${project.name}`}
                            title={canPlay ? undefined : 'Nothing rendered yet'}
                        >
                            {isThisBookPlaying ? <Pause size={20} aria-hidden="true" /> : <Play size={20} aria-hidden="true" className="library-book__play-icon" />}
                        </button>
                    </div>
                )}
            </div>

            {/* Clicking the text opens the book too; the cover button is the
                keyboard path, so this stays out of the tab order. */}
            <div className="library-book__meta" onClick={() => onOpen(project.id)}>
                <h3 className="library-book__title" title={project.name}>{project.name}</h3>
                <p className="library-book__author">{project.author || 'No author'}</p>
                <div className="library-book__status">
                    <BookStatusCapsule project={project} />
                </div>
            </div>
        </div>
    );
};
