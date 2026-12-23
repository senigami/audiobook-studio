import { useMemo, useRef, useSyncExternalStore } from 'react';
import { BookOpen } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { buildNavModel, getActiveBookId, getActiveNavId, type NavGroup } from '@/app/layout/navData';
import { getRecentBooks, subscribeRecentBooks } from '@/app/layout/recentBooks';
import { useDevMode } from '@/utils/devMode';
import { useThemeToggle } from '@/utils/theme';
import { useFocusTrap } from '@/hooks/useFocusTrap';

interface MobileNavDrawerProps {
  open: boolean;
  onClose: () => void;
  queueCount?: number;
}

export function MobileNavDrawer({ open, onClose, queueCount }: MobileNavDrawerProps) {
  const devMode = useDevMode();
  const model = useMemo(() => buildNavModel(devMode), [devMode]);
  const location = useLocation();
  const navigate = useNavigate();
  const activeNavId = getActiveNavId(location.pathname);
  const activeBookId = getActiveBookId(location.pathname);
  const recentBooks = useSyncExternalStore(subscribeRecentBooks, getRecentBooks, getRecentBooks);
  const { ThemeIcon, themeLabel, themeAriaLabel, handleThemeToggle } = useThemeToggle();
  const drawerRef = useRef<HTMLElement>(null);
  useFocusTrap(drawerRef, open);

  if (!open) {
    return null;
  }

  const handleItemClick = (path: string) => {
    navigate(path);
    onClose();
  };

  // On a phone the Queue item goes straight to the Queue page: there is no
  // sidebar for its popover to sit beside.
  const renderGroup = (group: NavGroup) => (
    <div key={group.id} className="mobile-nav-drawer__group" role="group" aria-label={group.label ?? undefined}>
      {group.label ? <div className="mobile-nav-drawer__group-label" aria-hidden="true">{group.label}</div> : null}
      <div className="mobile-nav-drawer__group-items">
        {group.items.map((item) => {
          const isActive = activeNavId === item.id;
          const showBadge = item.badge === 'queue' && typeof queueCount === 'number' && queueCount > 0;

          return (
            <button
              key={item.id}
              type="button"
              className={isActive ? 'mobile-nav-drawer__item mobile-nav-drawer__item--active' : 'mobile-nav-drawer__item'}
              aria-current={isActive ? 'page' : undefined}
              aria-label={showBadge ? `${item.label}, ${queueCount} active` : item.label}
              onClick={() => handleItemClick(item.path)}
            >
              <item.icon aria-hidden="true" size={18} strokeWidth={isActive ? 2.4 : 2} />
              <span className="mobile-nav-drawer__label">{item.label}</span>
              {showBadge ? <span className="mobile-nav-drawer__badge" aria-hidden="true">{queueCount}</span> : null}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <>
      <div className="mobile-nav-backdrop" onClick={onClose} aria-hidden="true" />
      <aside
        ref={drawerRef}
        className="mobile-nav-drawer"
        aria-label="Mobile navigation"
        role="dialog"
        aria-modal="true"
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
        }}
      >
        <div className="mobile-nav-drawer__content">
          {model.top.map(renderGroup)}
          {recentBooks.length > 0 ? (
            <div className="mobile-nav-drawer__group" role="group" aria-label="Recent books">
              <div className="mobile-nav-drawer__group-label" aria-hidden="true">Recent books</div>
              <div className="mobile-nav-drawer__group-items">
                {recentBooks.map((book) => {
                  const isActive = activeBookId === book.id;
                  return (
                    <button
                      key={book.id}
                      type="button"
                      className={isActive ? 'mobile-nav-drawer__item mobile-nav-drawer__item--active' : 'mobile-nav-drawer__item'}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => handleItemClick(`/book/${encodeURIComponent(book.id)}`)}
                    >
                      <span className="nav-rail__book-cover" aria-hidden="true">
                        {book.coverUrl ? <img src={book.coverUrl} alt="" /> : <BookOpen size={12} />}
                      </span>
                      <span className="mobile-nav-drawer__label">{book.title}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
          <div className="mobile-nav-drawer__pinned">
            {model.bottom.map(renderGroup)}
          </div>
        </div>

        <div className="mobile-nav-drawer__bottom">
          <button
            type="button"
            className="mobile-nav-drawer__theme"
            onClick={handleThemeToggle}
            aria-label={themeAriaLabel}
          >
            <ThemeIcon aria-hidden="true" size={18} />
            <span>{themeLabel}</span>
          </button>
        </div>
      </aside>
    </>
  );
}
