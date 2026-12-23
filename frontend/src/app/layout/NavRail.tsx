import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { BookOpen, ChevronLeft, ChevronRight } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { BrandLogo } from '@/components/layout/BrandLogo';
import { buildNavModel, getActiveBookId, getActiveNavId, type NavGroup, type NavItem } from '@/app/layout/navData';
import { LAYERS } from '@/app/layout/layering';
import { QUEUE_POPOVER_TRIGGER_ATTR, QueuePopover } from '@/app/layout/QueuePopover';
import { getRecentBooks, subscribeRecentBooks } from '@/app/layout/recentBooks';
import {
  closeQueuePopover,
  getQueuePopoverOpen,
  subscribeQueuePopover,
  toggleQueuePopover,
} from '@/app/layout/queuePopoverStore';
import type { Job, ProcessingQueueItem } from '@/types';
import {
  MAX_RAIL_WIDTH,
  MIN_RAIL_WIDTH,
  setRailCollapsed,
  setRailWidth,
  useRailCollapsed,
  useRailWidth,
} from '@/utils/railState';
import { useDevMode } from '@/utils/devMode';
import { useThemeToggle } from '@/utils/theme';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';

interface NavRailProps {
  queueCount?: number;
  /** Live queue rows and job overlays for the Queue popover. */
  queue?: ProcessingQueueItem[];
  jobs?: Record<string, Job>;
  paused?: boolean;
  onRefreshQueue?: () => void | Promise<void>;
}

const NO_QUEUE: ProcessingQueueItem[] = [];

// A quick mouse pass-through over the 64px collapsed rail shouldn't flash the
// overlay open and shut — only a deliberate hover (dwell) should trigger it,
// and a brief moment of leaving shouldn't instantly snap it closed either.
const HOVER_EXPAND_DELAY_MS = 220;
const HOVER_COLLAPSE_DELAY_MS = 200;

export function NavRail({ queueCount, queue = NO_QUEUE, jobs, paused = false, onRefreshQueue }: NavRailProps) {
  const collapsed = useRailCollapsed();
  const railWidth = useRailWidth();
  const devMode = useDevMode();
  const location = useLocation();
  const navigate = useNavigate();
  const [hoverExpanded, setHoverExpanded] = useState(false);
  const hoverTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearHoverTimeout = useCallback(() => {
    if (hoverTimeoutRef.current !== null) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => clearHoverTimeout, [clearHoverTimeout]);
  const [isResizing, setIsResizing] = useState(false);
  const dragStateRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const bodyStylesRef = useRef<{ userSelect: string; cursor: string } | null>(null);
  const { ThemeIcon, themeLabel, themeAriaLabel, handleThemeToggle } = useThemeToggle();

  const model = useMemo(() => buildNavModel(devMode), [devMode]);
  const activeNavId = getActiveNavId(location.pathname);
  const activeBookId = getActiveBookId(location.pathname);
  const recentBooks = useSyncExternalStore(subscribeRecentBooks, getRecentBooks, getRecentBooks);
  const queuePopoverOpen = useSyncExternalStore(subscribeQueuePopover, getQueuePopoverOpen, getQueuePopoverOpen);
  const queueButtonRef = useRef<HTMLButtonElement | null>(null);
  // The popover sits beside the Queue item that opened it: the panel's, or the
  // hover overlay's when the rail is collapsed. Falls back to the panel's item
  // (pages open the popover too, and the overlay unmounts on mouse leave).
  const queueTriggerRef = useRef<HTMLElement | null>(null);
  const popoverAnchorRef = useMemo(
    () => ({
      get current(): HTMLElement | null {
        const clicked = queueTriggerRef.current;
        return clicked && clicked.isConnected ? clicked : queueButtonRef.current;
      },
    }),
    [],
  );

  // A page change closes the Queue popover (Show all, a sidebar item, a link).
  useEffect(() => {
    closeQueuePopover();
  }, [location.pathname]);
  const showOverlay = collapsed && hoverExpanded;

  const finishResize = useCallback(() => {
    dragStateRef.current = null;
    setIsResizing(false);

    const previousStyles = bodyStylesRef.current;
    if (previousStyles) {
      document.body.style.userSelect = previousStyles.userSelect;
      document.body.style.cursor = previousStyles.cursor;
      bodyStylesRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!isResizing) {
      return undefined;
    }

    const handlePointerMove = (event: PointerEvent) => {
      const dragState = dragStateRef.current;
      if (!dragState) {
        return;
      }

      event.preventDefault();
      setRailWidth(dragState.startWidth + (event.clientX - dragState.startX));
    };

    const handlePointerEnd = () => {
      finishResize();
    };

    bodyStylesRef.current = {
      userSelect: document.body.style.userSelect,
      cursor: document.body.style.cursor,
    };
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerEnd);
    window.addEventListener('pointercancel', handlePointerEnd);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerEnd);
      window.removeEventListener('pointercancel', handlePointerEnd);
      finishResize();
    };
  }, [finishResize, isResizing]);

  const handleResizePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (collapsed) {
      return;
    }

    event.preventDefault();
    dragStateRef.current = {
      startX: event.clientX,
      startWidth: railWidth,
    };
    setIsResizing(true);
  };

  const handleResizeKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (collapsed) {
      return;
    }

    const step = event.shiftKey ? 32 : 16;

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setRailWidth(railWidth - step);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setRailWidth(railWidth + step);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setRailWidth(MIN_RAIL_WIDTH);
    } else if (event.key === 'End') {
      event.preventDefault();
      setRailWidth(MAX_RAIL_WIDTH);
    }
  };

  const renderItem = (item: NavItem, variant: 'panel' | 'overlay', compact: boolean) => {
    const showLabels = !compact;
    const isActive = activeNavId === item.id;
    const showBadge = item.badge === 'queue' && typeof queueCount === 'number' && queueCount > 0;
    const badgeLabel = showBadge ? `${item.label}, ${queueCount} active` : item.label;

    if (item.opensQueuePopover) {
      return (
        <button
          key={item.id}
          ref={variant === 'panel' ? queueButtonRef : undefined}
          type="button"
          className={isActive ? 'nav-rail__item nav-rail__item--active' : 'nav-rail__item'}
          aria-label={badgeLabel}
          aria-haspopup="dialog"
          aria-expanded={queuePopoverOpen}
          title={compact ? item.label : undefined}
          {...{ [QUEUE_POPOVER_TRIGGER_ATTR]: '' }}
          onClick={(event) => {
            queueTriggerRef.current = event.currentTarget;
            toggleQueuePopover();
          }}
        >
          <item.icon aria-hidden="true" size={18} strokeWidth={isActive ? 2.4 : 2} />
          {showLabels ? <span className="nav-rail__label">{item.label}</span> : null}
          {showBadge ? (
            <span
              aria-hidden="true"
              className={compact ? 'nav-rail__badge nav-rail__badge--collapsed' : 'nav-rail__badge'}
            >
              {queueCount}
            </span>
          ) : null}
        </button>
      );
    }

    return (
      <button
        key={item.id}
        type="button"
        className={isActive ? 'nav-rail__item nav-rail__item--active' : 'nav-rail__item'}
        aria-current={isActive ? 'page' : undefined}
        aria-label={item.label}
        title={compact ? item.label : undefined}
        onClick={() => navigate(item.path)}
      >
        <item.icon aria-hidden="true" size={18} strokeWidth={isActive ? 2.4 : 2} />
        {showLabels ? <span className="nav-rail__label">{item.label}</span> : null}
      </button>
    );
  };

  const renderGroup = (group: NavGroup, variant: 'panel' | 'overlay', compact: boolean) => (
    <div key={group.id} className="nav-rail__group" role="group" aria-label={group.label ?? undefined}>
      {group.label && !compact ? <div className="nav-rail__group-label" aria-hidden="true">{group.label}</div> : null}
      <div className="nav-rail__group-items">
        {group.items.map((item) => renderItem(item, variant, compact))}
      </div>
    </div>
  );

  const renderRecentBooks = (compact: boolean) => {
    if (recentBooks.length === 0) return null;
    return (
      <div className="nav-rail__group" role="group" aria-label="Recent books">
        {!compact ? <div className="nav-rail__group-label" aria-hidden="true">Recent books</div> : null}
        <div className="nav-rail__group-items">
          {recentBooks.map((book) => {
            const isActive = activeBookId === book.id;
            return (
              <button
                key={book.id}
                type="button"
                className={isActive ? 'nav-rail__item nav-rail__item--active nav-rail__item--book' : 'nav-rail__item nav-rail__item--book'}
                aria-current={isActive ? 'page' : undefined}
                aria-label={book.title}
                title={compact ? book.title : undefined}
                onClick={() => navigate(`/book/${encodeURIComponent(book.id)}`)}
              >
                <span className="nav-rail__book-cover" aria-hidden="true">
                  {book.coverUrl ? <img src={book.coverUrl} alt="" /> : <BookOpen size={12} />}
                </span>
                {!compact ? <span className="nav-rail__label">{book.title}</span> : null}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const renderRailContent = (variant: 'panel' | 'overlay', compact: boolean) => {
    const ChevronIcon = compact ? ChevronRight : ChevronLeft;
    const chevronLabel = compact ? 'Expand rail' : 'Collapse rail';

    return (
      <>
        <div className="nav-rail__brand">
          <button
            type="button"
            className="nav-rail__brand-btn"
            aria-label="Audiobook Studio home"
            title={compact ? 'Audiobook Studio home' : undefined}
            onClick={() => navigate('/')}
          >
            <BrandLogo scale={0.62} showIcon className={compact ? 'nav-rail__brand-logo--compact' : undefined} />
          </button>
        </div>

        <div className="nav-rail__content-body">
          {model.top.map((group) => renderGroup(group, variant, compact))}
          {renderRecentBooks(compact)}
        </div>

        <div className="nav-rail__pinned">
          {model.bottom.map((group) => renderGroup(group, variant, compact))}
        </div>

        <div className="nav-rail__bottom">
          {compact ? (
            <>
              <button
                type="button"
                className="nav-rail__bottom-button nav-rail__bottom-button--icon"
                onClick={handleThemeToggle}
                aria-label={themeAriaLabel}
                title={themeAriaLabel}
              >
                <ThemeIcon aria-hidden="true" size={18} />
              </button>

              <button
                type="button"
                className="nav-rail__bottom-button nav-rail__bottom-button--icon"
                onClick={() => setRailCollapsed(!collapsed)}
                aria-label={chevronLabel}
                title={chevronLabel}
              >
                <ChevronIcon aria-hidden="true" size={18} />
              </button>
            </>
          ) : (
            <div className="nav-rail__bottom-row">
              <button
                type="button"
                className="nav-rail__bottom-button nav-rail__bottom-button--theme"
                onClick={handleThemeToggle}
              >
                <ThemeIcon aria-hidden="true" size={18} />
                <span className="nav-rail__bottom-label">{themeLabel}</span>
              </button>

              <button
                type="button"
                className="nav-rail__bottom-button nav-rail__bottom-button--chevron"
                onClick={() => setRailCollapsed(!collapsed)}
                aria-label={chevronLabel}
                title={chevronLabel}
              >
                <ChevronIcon aria-hidden="true" size={18} />
              </button>
            </div>
          )}
        </div>
      </>
    );
  };

  return (
    <nav
      className={collapsed ? 'nav-rail nav-rail--collapsed' : 'nav-rail'}
      aria-label="Primary"
      style={{ '--nav-rail-expanded-width': `${railWidth}px` } as CSSProperties}
      onMouseEnter={() => {
        if (!collapsed) {
          return;
        }
        clearHoverTimeout();
        hoverTimeoutRef.current = setTimeout(() => {
          setHoverExpanded(true);
        }, HOVER_EXPAND_DELAY_MS);
      }}
      onMouseLeave={() => {
        clearHoverTimeout();
        hoverTimeoutRef.current = setTimeout(() => {
          setHoverExpanded(false);
        }, HOVER_COLLAPSE_DELAY_MS);
      }}
    >
      <div className="nav-rail__panel" aria-hidden={showOverlay ? true : undefined}>
        {renderRailContent('panel', collapsed)}
      </div>

      {!collapsed ? (
        <div
          className={isResizing ? 'nav-rail__resize-handle nav-rail__resize-handle--active' : 'nav-rail__resize-handle'}
          role="separator"
          aria-label="Resize sidebar"
          aria-orientation="vertical"
          aria-valuemin={MIN_RAIL_WIDTH}
          aria-valuemax={MAX_RAIL_WIDTH}
          aria-valuenow={Math.round(railWidth)}
          tabIndex={0}
          onPointerDown={handleResizePointerDown}
          onKeyDown={handleResizeKeyDown}
        />
      ) : null}

      {showOverlay ? (
        <div className="nav-rail__overlay" style={{ zIndex: LAYERS.RAIL_OVERLAY }}>
          <div className="nav-rail__panel nav-rail__panel--overlay">{renderRailContent('overlay', false)}</div>
        </div>
      ) : null}

      <QueuePopover
        open={queuePopoverOpen}
        onClose={closeQueuePopover}
        anchorRef={popoverAnchorRef}
        queue={queue}
        jobs={jobs}
        paused={paused}
        onRefresh={onRefreshQueue}
      />
    </nav>
  );
}
