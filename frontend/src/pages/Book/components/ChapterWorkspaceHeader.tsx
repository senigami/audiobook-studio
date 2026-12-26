import { memo, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bookmark, BookMarked, ChevronDown, ChevronLeft, ChevronRight, Library, PencilLine, SkipForward } from 'lucide-react';
import type { Chapter, Job } from '@/types';
import { setLastChapter } from '@/pages/Book/lib/stages';
import { StatusOrb } from '@/components/ui/StatusOrb';
import { BookmarkList } from '@/components/BookmarkList';
import { pickRelevantJob } from '@/utils/jobSelection';
import { isPendingJobStatus } from '@/utils/jobStatus';
import { useBookmarks, addBookmark, removeBookmark } from '@/store/bookmarks';

interface ChapterWorkspaceHeaderProps {
  bookId: string;
  /** The book's title, shown in the subtitle ("Chapter 2 of 3 · Title"). */
  bookTitle?: string;
  chapters: Chapter[];
  activeChapterId: string;
  jobs?: Record<string, Job>;
  /** Starts renaming the chapter (the workspace toolbar owns the field). */
  onRename?: () => void;
}

// ---------------------------------------------------------------------------
// Helper: find the most relevant in-flight job for a chapter (mirrors
// ChapterTable.tsx's pickChapterJob — same StatusOrb data contract, reused
// rather than re-derived so the two views never drift).

function pickChapterJob(chapter: Chapter, jobs: Record<string, Job>): Job | undefined {
  return pickRelevantJob(
    Object.values(jobs).filter((job) =>
      job.project_id === chapter.project_id &&
      (job.chapter_id === chapter.id || job.chapter_file?.includes(chapter.id)),
    ),
  );
}

// ---------------------------------------------------------------------------
// Helper: is a chapter fully rendered?

function isChapterFullyRendered(chapter: Chapter): boolean {
  if (chapter.audio_status === 'done') return true;
  const total = chapter.total_segments_count;
  const done = chapter.done_segments_count;
  if (typeof total === 'number' && typeof done === 'number' && total > 0) {
    return done >= total;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Helper: find the next unrendered chapter after `activeChapterId`, wrapping around.

function findNextUnrenderedChapterId(
  chapters: Chapter[],
  activeChapterId: string,
): string | null {
  if (chapters.length === 0) return null;

  const activeIndex = chapters.findIndex((c) => c.id === activeChapterId);
  // Walk from the chapter AFTER the current one, wrapping around, back to (not including) activeIndex
  for (let offset = 1; offset < chapters.length; offset++) {
    const idx = (activeIndex + offset) % chapters.length;
    if (!isChapterFullyRendered(chapters[idx])) {
      return chapters[idx].id;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// ChapterOption — one row of the chapter switcher. Memoized so a focus move
// (arrow key) re-renders only the two rows whose `isFocused` changed, not every
// row and its StatusOrb: on a 150-chapter book a full traversal otherwise
// re-renders the whole list on every key press. It takes no callbacks for
// that reason; the listbox handles clicks by delegation.

const ChapterOption = memo(function ChapterOption({
  chapter,
  index,
  isActive,
  isFocused,
  activeJob,
  optionRefs,
}: {
  chapter: Chapter;
  index: number;
  isActive: boolean;
  isFocused: boolean;
  activeJob: Job | undefined;
  optionRefs: React.MutableRefObject<(HTMLDivElement | null)[]>;
}) {
  const queuePending = !activeJob && chapter.audio_status === 'processing';
  return (
    <div
      ref={(el) => {
        optionRefs.current[index] = el;
      }}
      role="option"
      aria-selected={isActive}
      tabIndex={isFocused ? 0 : -1}
      data-chapter-id={chapter.id}
      className={`workspace-chapter-dropdown__item${isActive ? ' workspace-chapter-dropdown__item--active' : ''}`}
    >
      <span className="workspace-chapter-dropdown__num" aria-hidden="true">
        {index + 1}
      </span>
      <StatusOrb
        chap={chapter}
        activeJob={activeJob}
        queuePending={queuePending}
        doneSegments={chapter.done_segments_count}
        totalSegments={chapter.total_segments_count}
        size={16}
      />
      <span className="workspace-chapter-dropdown__title">{chapter.title}</span>
    </div>
  );
});

// ---------------------------------------------------------------------------
// ChapterDropdown — existing chapter switcher

function ChapterDropdown({
  chapters,
  activeChapterId,
  jobs = {},
  focusedIndex,
  optionRefs,
  listboxRef,
  onKeyDown,
  onSelect,
  onClose,
}: {
  chapters: Chapter[];
  activeChapterId: string;
  jobs?: Record<string, Job>;
  focusedIndex: number;
  optionRefs: React.MutableRefObject<(HTMLDivElement | null)[]>;
  listboxRef: React.RefObject<HTMLDivElement | null>;
  onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  onSelect: (chapterId: string) => void;
  onClose: () => void;
}) {
  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const option = (e.target as HTMLElement).closest<HTMLElement>('[role="option"]');
    const chapterId = option?.dataset.chapterId;
    if (!chapterId) return;
    e.stopPropagation();
    onSelect(chapterId);
    onClose();
  };
  return (
    <div
      ref={listboxRef}
      className="workspace-chapter-dropdown"
      role="listbox"
      aria-label="Switch chapter"
      onKeyDown={onKeyDown}
      onClick={handleClick}
    >
      {chapters.map((ch, idx) => (
        <ChapterOption
          key={ch.id}
          chapter={ch}
          index={idx}
          isActive={ch.id === activeChapterId}
          isFocused={idx === focusedIndex}
          activeJob={pickChapterJob(ch, jobs)}
          optionRefs={optionRefs}
        />
      ))}
    </div>
  );
}

/**
 * The chapter editor's navigation title (M3): a back button to Contents and
 * the chapter title with a subtitle ("Chapter 2 of 3 · Book title"). The
 * title opens the chapter menu: previous, next, next unrendered, bookmark,
 * bookmarks and rename, then every chapter to switch to. DirectorsConsole's
 * toolbar hosts it at its leading edge.
 */
export function ChapterWorkspaceHeader({
  bookId,
  bookTitle,
  chapters,
  activeChapterId,
  jobs = {},
  onRename,
}: ChapterWorkspaceHeaderProps) {
  const navigate = useNavigate();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const bookmarksRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listboxRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLDivElement | null)[]>([]);
  const closingRef = useRef(false);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [liveMessage, setLiveMessage] = useState('');
  const prevStatusesRef = useRef<Record<string, string>>({});

  // All bookmarks (across books) for the panel list
  const allBookmarks = useBookmarks();

  const activeIndex = chapters.findIndex((c) => c.id === activeChapterId);
  const activeChapter = chapters[activeIndex] ?? null;
  const prevChapterId = activeIndex > 0 ? (chapters[activeIndex - 1]?.id ?? null) : null;
  const nextChapterId =
    activeIndex >= 0 && activeIndex < chapters.length - 1
      ? (chapters[activeIndex + 1]?.id ?? null)
      : null;

  const nextUnrenderedId = findNextUnrenderedChapterId(chapters, activeChapterId);
  const allRendered = nextUnrenderedId === null;

  // Commands name the chapter they act on, so a screen reader hears
  // "Previous chapter: Chapter 3" rather than a bare "Previous chapter".
  const prevChapterTitle = prevChapterId ? (chapters[activeIndex - 1]?.title ?? '') : '';
  const nextChapterTitle = nextChapterId ? (chapters[activeIndex + 1]?.title ?? '') : '';
  const nextUnrenderedTitle = nextUnrenderedId
    ? (chapters.find((c) => c.id === nextUnrenderedId)?.title ?? '')
    : '';
  const activeChapterTitle = activeChapter?.title ?? '';
  const withChapter = (action: string, title: string) => (title ? `${action}: ${title}` : action);

  const position = activeIndex >= 0 ? `Chapter ${activeIndex + 1} of ${chapters.length}` : '';
  const subtitle = [position, bookTitle].filter(Boolean).join(' · ');

  // Single authoritative close path: both the Escape-keydown handler and the
  // wrapper-blur fallback route through here. `closingRef` makes it idempotent
  // so a blur/keydown race can't produce a second, conflicting close (gap 2 /
  // INV-NAV-3b / round-4 addition 6) — whichever fires first wins, the other
  // is a no-op.
  const closeDropdown = (returnFocusToTrigger: boolean) => {
    if (closingRef.current) return;
    closingRef.current = true;
    setDropdownOpen(false);
    if (returnFocusToTrigger) {
      triggerRef.current?.focus();
    }
  };

  const handleToggleDropdown = () => {
    setDropdownOpen((open) => !open);
  };

  // Close the chapter menu when focus leaves it entirely. This is a fallback
  // for pointer-driven "click elsewhere" dismissal only: the Escape key uses
  // `closeDropdown` directly, and `closingRef` prevents this from
  // double-firing the close path when both happen in the same tick.
  const handleDropdownWrapperBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    if (!dropdownRef.current?.contains(e.relatedTarget as Node)) {
      closeDropdown(false);
    }
  };

  // Initial-focus-on-open (gap 1): move real DOM focus onto the active
  // chapter's option (or the first option if none is active) as soon as the
  // menu opens, and reset the race-guard for the new open session.
  useEffect(() => {
    if (!dropdownOpen) return;
    closingRef.current = false;
    const initialIndex = activeIndex >= 0 ? activeIndex : 0;
    setFocusedIndex(initialIndex);
    // Reset the status baseline for the live-region diff below so opening
    // the menu never itself announces a "change".
    const baseline: Record<string, string> = {};
    chapters.forEach((ch) => {
      const activeJob = pickChapterJob(ch, jobs);
      baseline[ch.id] = activeJob?.status ?? ch.audio_status;
    });
    prevStatusesRef.current = baseline;
    setLiveMessage('');
    // With one chapter there is no list: focus the first command instead.
    if (chapters.length <= 1) {
      dropdownRef.current?.querySelector<HTMLButtonElement>('.chapter-menu__command:not(:disabled)')?.focus();
    }
    // Deliberately only re-runs on open/close, not on every chapters/jobs
    // change — the cross-book reset effect below handles chapters-identity
    // changes while already open.
  }, [dropdownOpen]);

  // Round-4 addition 3 / INV-NAV-3c: every focusedIndex change (initial focus
  // or arrow-key nav) moves real DOM focus and scrolls the option into view —
  // never just a state/visual update.
  useEffect(() => {
    if (!dropdownOpen || chapters.length <= 1) return;
    const el = optionRefs.current[focusedIndex];
    if (el) {
      el.focus();
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [dropdownOpen, focusedIndex]);

  // Round-4 addition 8: if `chapters` changes identity while the menu is
  // open (e.g. the user switched to a different, shorter book), clamp
  // focusedIndex back into range rather than leaving it pointing past the end
  // or at a stale ref.
  useEffect(() => {
    if (!dropdownOpen) return;
    setFocusedIndex((idx) => {
      if (chapters.length === 0) return 0;
      return Math.min(idx, chapters.length - 1);
    });
  }, [chapters]);

  // Scoped aria-live announcement: if a visible row's status changes while
  // the menu is open, announce it (not a general app-wide live region).
  useEffect(() => {
    if (!dropdownOpen) return;
    const prev = prevStatusesRef.current;
    const next: Record<string, string> = {};
    let changedMessage: string | null = null;
    chapters.forEach((ch) => {
      const activeJob = pickChapterJob(ch, jobs);
      const status = isPendingJobStatus(activeJob?.status) ? 'queued' : (activeJob?.status ?? ch.audio_status);
      next[ch.id] = status;
      if (prev[ch.id] !== undefined && prev[ch.id] !== status) {
        changedMessage = `${ch.title} status: ${status}`;
      }
    });
    prevStatusesRef.current = next;
    if (changedMessage) setLiveMessage(changedMessage);
  }, [dropdownOpen, chapters, jobs]);

  // Bookmarks panel: focus its first control on open so Escape and Tab work.
  useEffect(() => {
    if (!bookmarksOpen) return;
    const panel = bookmarksRef.current;
    (panel?.querySelector<HTMLElement>('button') ?? panel)?.focus();
  }, [bookmarksOpen]);

  const handleListboxKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (chapters.length === 0) return;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setFocusedIndex((idx) => (idx + 1) % chapters.length);
        break;
      case 'ArrowUp':
        e.preventDefault();
        setFocusedIndex((idx) => (idx - 1 + chapters.length) % chapters.length);
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        {
          const ch = chapters[focusedIndex];
          if (ch) {
            goToChapter(ch.id);
            closeDropdown(false);
          }
        }
        break;
      default:
        break;
    }
  };

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeDropdown(true);
    }
  };

  const goToChapter = (chapterId: string) => {
    setLastChapter(bookId, chapterId);
    navigate(`/book/${bookId}/chapter/${chapterId}`);
  };

  const handleBack = () => {
    navigate(`/book/${bookId}/contents`);
  };

  // Close bookmarks panel when focus leaves it
  const handleBookmarksWrapperBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    if (!bookmarksRef.current?.contains(e.relatedTarget as Node)) {
      setBookmarksOpen(false);
    }
  };

  const handleAddBookmark = () => {
    const label = activeChapter?.title ?? activeChapterId;
    addBookmark({ bookId, chapterId: activeChapterId, label });
  };

  const handleBookmarkNavigate = (targetBookId: string, targetChapterId: string) => {
    setLastChapter(targetBookId, targetChapterId);
    navigate(`/book/${targetBookId}/chapter/${targetChapterId}`);
  };

  const currentChapterIsBookmarked = allBookmarks.some(
    (bm) => bm.bookId === bookId && bm.chapterId === activeChapterId,
  );

  // A command closes the menu first, then acts.
  const runCommand = (action: () => void) => {
    closeDropdown(false);
    action();
  };

  const command = (
    key: string,
    Icon: typeof ChevronLeft,
    text: string,
    ariaLabel: string,
    onClick: () => void,
    options: { disabled?: boolean; title?: string; pressed?: boolean; keepOpen?: boolean } = {},
  ) => (
    <button
      key={key}
      type="button"
      className="chapter-menu__command"
      onClick={options.keepOpen ? onClick : () => runCommand(onClick)}
      disabled={options.disabled}
      aria-label={ariaLabel}
      aria-pressed={options.pressed}
      title={options.title}
    >
      <Icon size={14} strokeWidth={2.2} aria-hidden="true" />
      <span>{text}</span>
    </button>
  );

  return (
    <div className="chapter-workspace-header" role="group" aria-label="Chapter navigation">
      <button
        type="button"
        className="chapter-workspace-header__back"
        onClick={handleBack}
        aria-label="Back to Contents"
        title="Back to Contents"
      >
        <ChevronLeft size={18} strokeWidth={2.2} aria-hidden="true" />
      </button>

      <div
        ref={dropdownRef}
        className="chapter-workspace-header__switcher"
        onBlur={handleDropdownWrapperBlur}
      >
        <button
          ref={triggerRef}
          type="button"
          className={`chapter-workspace-header__switcher-trigger${dropdownOpen ? ' chapter-workspace-header__switcher-trigger--open' : ''}`}
          onClick={handleToggleDropdown}
          aria-haspopup="dialog"
          aria-expanded={dropdownOpen}
          aria-label={withChapter('Chapter menu', activeChapterTitle)}
          data-testid="chapter-title-menu"
        >
          <span className="chapter-workspace-header__title-row">
            <span className="chapter-workspace-header__title" aria-current="page">
              {activeChapter?.title ?? activeChapterId}
            </span>
            <ChevronDown size={14} strokeWidth={2.4} aria-hidden="true" />
          </span>
          {subtitle && <span className="chapter-workspace-header__subtitle">{subtitle}</span>}
        </button>

        {dropdownOpen && (
          <div className="chapter-menu" role="dialog" aria-label="Chapter menu" onKeyDown={handleMenuKeyDown}>
            <div className="chapter-menu__commands">
              {command('prev', ChevronLeft, 'Previous chapter', withChapter('Previous chapter', prevChapterTitle),
                (() => prevChapterId && goToChapter(prevChapterId)),
                { disabled: !prevChapterId, title: prevChapterId ? `Previous: ${prevChapterTitle}` : 'No previous chapter' })}
              {command('next', ChevronRight, 'Next chapter', withChapter('Next chapter', nextChapterTitle),
                (() => nextChapterId && goToChapter(nextChapterId)),
                { disabled: !nextChapterId, title: nextChapterId ? `Next: ${nextChapterTitle}` : 'No next chapter' })}
              {command('jump', SkipForward, 'Next unrendered chapter', withChapter('Jump to next unrendered chapter', nextUnrenderedTitle),
                (() => nextUnrenderedId && goToChapter(nextUnrenderedId)),
                { disabled: allRendered, title: allRendered ? 'All chapters rendered' : withChapter('Jump to next unrendered chapter', nextUnrenderedTitle) })}
              <div className="chapter-menu__separator" role="separator" />
              {command('bookmark', currentChapterIsBookmarked ? BookMarked : Bookmark,
                currentChapterIsBookmarked ? 'Bookmarked' : 'Bookmark this chapter',
                withChapter('Bookmark this chapter', activeChapterTitle),
                handleAddBookmark,
                { pressed: currentChapterIsBookmarked, title: 'Bookmark this chapter', keepOpen: true })}
              {command('bookmarks', Library,
                allBookmarks.length > 0 ? `Bookmarks (${allBookmarks.length > 99 ? '99+' : allBookmarks.length})` : 'Bookmarks',
                'Show bookmarks',
                (() => setBookmarksOpen(true)),
                { title: 'Show bookmarks' })}
              {onRename && command('rename', PencilLine, 'Rename chapter', 'Rename chapter', onRename)}
            </div>

            {chapters.length > 1 && (
              <>
                <div className="chapter-menu__separator" role="separator" />
                <div className="chapter-menu__heading" aria-hidden="true">Chapters</div>
                <ChapterDropdown
                  chapters={chapters}
                  activeChapterId={activeChapterId}
                  jobs={jobs}
                  focusedIndex={focusedIndex}
                  optionRefs={optionRefs}
                  listboxRef={listboxRef}
                  onKeyDown={handleListboxKeyDown}
                  onSelect={goToChapter}
                  onClose={() => closeDropdown(false)}
                />
              </>
            )}

            {/* Scoped aria-live announcement for in-place chapter status changes
                while the menu is open (not a general app-wide live region). */}
            <div className="sr-only" aria-live="polite" role="status">
              {liveMessage}
            </div>
          </div>
        )}
      </div>

      {/* Bookmarks list panel, opened from the chapter menu */}
      {bookmarksOpen && (
        <div
          ref={bookmarksRef}
          tabIndex={-1}
          className="chapter-workspace-header__bookmarks-wrapper"
          onBlur={handleBookmarksWrapperBlur}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              setBookmarksOpen(false);
              triggerRef.current?.focus();
            }
          }}
        >
          <div role="menu" aria-label="Bookmarks">
            <BookmarkList
              entries={allBookmarks.map((bm) => ({
                id: bm.id,
                label: bm.label,
                // Distinguish bookmarks from other books — this header only
                // has the current book's id/chapters in scope, not a title
                // lookup for arbitrary books, so a generic marker (rather
                // than a fetched book title) is the honest, scoped fix for
                // "two identical chapter-title rows from different books
                // are indistinguishable."
                secondary: bm.bookId === bookId ? undefined : 'Other book',
              }))}
              onNavigate={(id) => {
                const bm = allBookmarks.find((b) => b.id === id);
                if (!bm) return;
                handleBookmarkNavigate(bm.bookId, bm.chapterId);
                setBookmarksOpen(false);
              }}
              onRemove={removeBookmark}
            />
          </div>
        </div>
      )}
    </div>
  );
}
