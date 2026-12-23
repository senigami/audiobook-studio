import { useRef, useSyncExternalStore } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { useLocation, useMatch, useNavigate } from 'react-router-dom';
import { Archive, ChevronDown, ChevronLeft, Ellipsis } from 'lucide-react';
import { getBookIdentitySnapshot, subscribeBookIdentity } from '@/app/layout/bookIdentityStore';
import { ToolbarMenu, type ToolbarMenuEntry } from '@/pages/ChapterEditor/components/DirectorsConsole/ToolbarMenu';
import {
  BOOK_STAGE_LABELS,
  TOOLBAR_STAGES,
  isBookStage,
  resolveLegacyStage,
  type BookStage,
} from '@/pages/Book/lib/stages';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { BOOK_STAGE_PANEL_ID, bookStageTabId, summarizeChapterProgress } from '@/app/layout/bookToolbarModel';

interface BookToolbarProps {
  /** The phone-width navigation button, placed first. */
  leading?: ReactNode;
}

/**
 * The window toolbar inside a book: back to Library, the book's title with
 * its render progress, the stages as one segmented control (a stage menu at
 * phone width) and a More menu that holds Backups.
 */
export function BookToolbar({ leading }: BookToolbarProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const stageMatch = useMatch('/book/:bookId/:stage');
  const bookMatch = useMatch('/book/:bookId/*');
  const isPhone = useMediaQuery('(max-width: 768px)');
  const identity = useSyncExternalStore(subscribeBookIdentity, getBookIdentitySnapshot, getBookIdentitySnapshot);
  const tabRefs = useRef<Partial<Record<BookStage, HTMLButtonElement | null>>>({});

  const bookId = bookMatch?.params.bookId ?? '';
  const rawStage = stageMatch?.params.stage;
  const stage: BookStage | null = isBookStage(rawStage) ? rawStage : resolveLegacyStage(rawStage) ?? null;
  // Stage routes show the stage control; the chapter editor keeps its own toolbar (M3).
  const onStageRoute = stage !== null;
  const stageInToolbar = (TOOLBAR_STAGES as readonly string[]).includes(stage ?? '');
  const knownIdentity = identity && identity.id === bookId ? identity : null;
  const title = knownIdentity?.title ?? '';
  const subtitle = knownIdentity ? summarizeChapterProgress(knownIdentity.chapters, knownIdentity.jobs) : null;

  const stageHref = (target: BookStage) => {
    // Carry ?chapter= so the chapter tools keep their chapter across stages.
    const chapterParam = new URLSearchParams(location.search).get('chapter');
    const base = `/book/${encodeURIComponent(bookId)}/${target}`;
    return chapterParam ? `${base}?chapter=${encodeURIComponent(chapterParam)}` : base;
  };

  const goToStage = (target: BookStage) => {
    if (target !== stage) navigate(stageHref(target));
  };

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = -1;
    if (event.key === 'ArrowRight') next = (index + 1) % TOOLBAR_STAGES.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + TOOLBAR_STAGES.length) % TOOLBAR_STAGES.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = TOOLBAR_STAGES.length - 1;
    if (next < 0) return;
    event.preventDefault();
    const target = TOOLBAR_STAGES[next];
    tabRefs.current[target]?.focus();
    goToStage(target);
  };

  const moreEntries: ToolbarMenuEntry[] = [
    {
      kind: 'item',
      id: 'backups',
      label: 'Backups',
      icon: Archive,
      onSelect: () => navigate(`/book/${encodeURIComponent(bookId)}/backups`),
    },
  ];

  const stageMenuEntries: ToolbarMenuEntry[] = TOOLBAR_STAGES.map((target) => ({
    kind: 'check',
    id: target,
    label: BOOK_STAGE_LABELS[target],
    checked: target === stage,
    role: 'menuitemradio',
    onSelect: () => goToStage(target),
  }));

  return (
    <div className="book-toolbar" data-testid="book-toolbar">
      <div className="book-toolbar__leading">
        {leading}
        {onStageRoute ? (
          <button
            type="button"
            className="book-toolbar__icon-btn"
            aria-label="Back to Library"
            title="Back to Library"
            onClick={() => navigate('/library')}
          >
            <ChevronLeft aria-hidden="true" size={18} />
          </button>
        ) : null}
        <div className="book-toolbar__title-block">
          <div className="book-toolbar__title" title={title || undefined}>{title}</div>
          {subtitle ? <div className="book-toolbar__subtitle">{subtitle}</div> : null}
        </div>
      </div>

      <div className="book-toolbar__center">
        {onStageRoute && !isPhone ? (
          <div className="book-segmented" role="tablist" aria-label="Book stages">
            {TOOLBAR_STAGES.map((target, index) => {
              const selected = target === stage;
              // With no stage selected (Backups), the first tab takes focus.
              const focusable = selected || (!stageInToolbar && index === 0);
              return (
                <button
                  key={target}
                  ref={(element) => {
                    tabRefs.current[target] = element;
                  }}
                  id={bookStageTabId(target)}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={BOOK_STAGE_PANEL_ID}
                  tabIndex={focusable ? 0 : -1}
                  className={selected ? 'book-segmented__item book-segmented__item--selected' : 'book-segmented__item'}
                  onClick={() => goToStage(target)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                >
                  {BOOK_STAGE_LABELS[target]}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      <div className="book-toolbar__trailing">
        {onStageRoute && isPhone ? (
          <ToolbarMenu
            label={stage ? `Stage: ${BOOK_STAGE_LABELS[stage]}` : 'Stage'}
            triggerClassName="book-toolbar__stage-menu"
            trigger={
              <>
                <span>{stage ? BOOK_STAGE_LABELS[stage] : 'Stage'}</span>
                <ChevronDown aria-hidden="true" size={14} />
              </>
            }
            entries={stageMenuEntries}
          />
        ) : null}
        {bookId ? (
          <ToolbarMenu
            label="More"
            triggerClassName="book-toolbar__icon-btn"
            trigger={<Ellipsis aria-hidden="true" size={18} />}
            entries={moreEntries}
          />
        ) : null}
      </div>
    </div>
  );
}
