import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { BookOpen, ChevronLeft, ChevronRight } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { BrandLogo } from '@/components/layout/BrandLogo';
import { buildNavModel, getActiveBookId, getActiveNavId, getNavTarget, type NavGroup, type NavItem } from '@/app/layout/navData';
import { getRecentBooks, subscribeRecentBooks } from '@/app/layout/recentBooks';
import { getQueueDrawerOpen, subscribeQueueDrawer, toggleQueueDrawer } from '@/app/queueDrawerStore';
import {
  MAX_RAIL_WIDTH,
  MIN_RAIL_WIDTH,
  setRailCollapsed,
  setRailWidth,
  useRailCollapsed,
  useRailWidth,
} from '@/utils/railState';
import { useDevMode } from '@/utils/devMode';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';

interface NavRailProps {
  queueCount?: number;
}

// A quick mouse pass-through over the 64px collapsed rail shouldn't flash the
// overlay open and shut — only a deliberate hover (dwell) should trigger it,
// and a brief moment of leaving shouldn't instantly snap it closed either.
const HOVER_EXPAND_DELAY_MS = 220;
const HOVER_COLLAPSE_DELAY_MS = 200;

const MAX_BADGE_COUNT = 99;
const IS_MAC = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent || '');
const QUEUE_SHORTCUT_LABEL = IS_MAC ? '\u2325Q' : 'Alt+Q';
const QUEUE_ARIA_SHORTCUT = 'Alt+Q';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.closest('[contenteditable]:not([contenteditable="false"])')) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function NavRail({ queueCount }: NavRailProps) {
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

  const model = useMemo(() => buildNavModel(devMode), [devMode]);
  const activeNavId = getActiveNavId(location.pathname);
  const activeBookId = getActiveBookId(location.pathname);
  const recentBooks = useSyncExternalStore(subscribeRecentBooks, getRecentBooks, getRecentBooks);
  const queueDrawerOpen = useSyncExternalStore(subscribeQueueDrawer, getQueueDrawerOpen, getQueueDrawerOpen);
  const panelQueueRef = useRef<HTMLButtonElement | null>(null);
  const showOverlay = collapsed && hoverExpanded;

  // Option+Q (Mac) or Alt+Q toggles the queue slide-out from anywhere. The
  // physical key is matched (`code`) because Option+Q types a character in
  // `key` on a Mac. A text field keeps the keystroke.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.code !== 'KeyQ' || !event.altKey) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.repeat) return;
      if (isEditableTarget(event.target)) return;
      event.preventDefault();
      toggleQueueDrawer();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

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
    const badgeText = typeof queueCount === 'number' && queueCount > MAX_BADGE_COUNT ? `${MAX_BADGE_COUNT}+` : queueCount;

    if (item.opensQueueDrawer) {
      return (
        <button
          key={item.id}
          ref={variant === 'panel' ? panelQueueRef : undefined}
          type="button"
          className={[
            'nav-rail__item',
            isActive ? 'nav-rail__item--active' : '',
            queueDrawerOpen ? 'nav-rail__item--pressed' : '',
          ].filter(Boolean).join(' ')}
          aria-label={badgeLabel}
          aria-haspopup="dialog"
          aria-expanded={queueDrawerOpen}
          aria-keyshortcuts={QUEUE_ARIA_SHORTCUT}
          title={`${item.label} ${QUEUE_SHORTCUT_LABEL}`}
          onClick={() => {
            if (variant === 'overlay') {
              // The hover overlay goes away once the pointer reaches the
              // slide-out, taking this button with it. Hand focus to the
              // panel's Queue item first, so closing the slide-out returns
              // focus to a button that is still there.
              clearHoverTimeout();
              setHoverExpanded(false);
              panelQueueRef.current?.focus();
            }
            toggleQueueDrawer();
          }}
        >
          <item.icon aria-hidden="true" size={18} strokeWidth={isActive || queueDrawerOpen ? 2.4 : 2} />
          {showLabels ? <span className="nav-rail__label">{item.label}</span> : null}
          {showBadge ? (
            <span
              aria-hidden="true"
              className={compact ? 'nav-rail__badge nav-rail__badge--collapsed' : 'nav-rail__badge'}
            >
              {badgeText}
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
        onClick={() => navigate(getNavTarget(item, location.pathname))}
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

        {/* Theme lives in Settings > General (M5); the bottom row keeps only the collapse control. */}
        <div className="nav-rail__bottom">
          <div className="nav-rail__bottom-row">
            <button
              type="button"
              className={compact ? 'nav-rail__bottom-button nav-rail__bottom-button--icon' : 'nav-rail__bottom-button nav-rail__bottom-button--chevron'}
              onClick={() => setRailCollapsed(!collapsed)}
              aria-label={chevronLabel}
              title={chevronLabel}
            >
              <ChevronIcon aria-hidden="true" size={18} />
            </button>
          </div>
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
        <div className="nav-rail__overlay">
          <div className="nav-rail__panel nav-rail__panel--overlay">{renderRailContent('overlay', false)}</div>
        </div>
      ) : null}
    </nav>
  );
}
