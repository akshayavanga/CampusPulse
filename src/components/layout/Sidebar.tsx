import { useEffect, useRef, type MouseEvent, type RefObject } from 'react';
import {
  Bell,
  BellRing,
  CalendarDays,
  ClipboardList,
  Database,
  FileText,
  GraduationCap,
  KeyRound,
  Layers,
  LayoutDashboard,
  Megaphone,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserCircle,
  Users,
  UsersRound,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useI18n } from '../../i18n/I18nContext.tsx';
import type { TranslationDictionary } from '../../i18n/types.ts';
import type { UserRole } from '../../types/api.ts';
import { getInitials } from '../../utils/format.ts';
import { getNextFocusTrapTarget } from '../ui/Modal.tsx';
import { LanguageToggle } from './LanguageToggle.tsx';

type NavGroupKey = keyof TranslationDictionary['nav']['groups'];
type NavItemKey = keyof TranslationDictionary['nav']['items'];

export interface NavItem {
  href: string;
  labelKey: NavItemKey;
  icon: typeof LayoutDashboard;
  requiresAuth?: boolean;
  requiresAdmin?: boolean;
  allowedRoles?: readonly UserRole[];
}

export interface NavGroup {
  key: NavGroupKey;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    key: 'dashboards',
    items: [
      {
        href: '/dashboard/student',
        labelKey: 'studentDashboard',
        icon: GraduationCap,
        requiresAuth: true,
        allowedRoles: ['student', 'organizer'],
      },
      {
        href: '/dashboard/organizer',
        labelKey: 'organizerDashboard',
        icon: CalendarDays,
        requiresAuth: true,
        allowedRoles: ['organizer'],
      },
      {
        href: '/dashboard/faculty',
        labelKey: 'facultyDashboard',
        icon: LayoutDashboard,
        requiresAuth: true,
        allowedRoles: ['faculty'],
      },
      {
        href: '/dashboard/admin',
        labelKey: 'adminDashboard',
        icon: ShieldCheck,
        requiresAdmin: true,
      },
    ],
  },
  {
    key: 'campus',
    items: [
      { href: '/events', labelKey: 'events', icon: CalendarDays, requiresAuth: true },
      { href: '/communities', labelKey: 'communities', icon: Users, requiresAuth: true },
      { href: '/teams', labelKey: 'teams', icon: UsersRound, requiresAuth: true },
    ],
  },
  {
    key: 'communications',
    items: [
      { href: '/announcements', labelKey: 'announcements', icon: Megaphone, requiresAuth: true },
      { href: '/alerts', labelKey: 'alerts', icon: ShieldAlert, requiresAuth: true },
      { href: '/notices', labelKey: 'notices', icon: BellRing, requiresAuth: true },
      { href: '/notifications', labelKey: 'notifications', icon: Bell, requiresAuth: true },
    ],
  },
  {
    key: 'account',
    items: [
      { href: '/account', labelKey: 'account', icon: UserCheck },
      { href: '/profile', labelKey: 'profile', icon: UserCircle, requiresAuth: true },
      { href: '/security', labelKey: 'security', icon: KeyRound, requiresAuth: true },
    ],
  },
  {
    key: 'administration',
    items: [
      { href: '/admin/users', labelKey: 'adminUsers', icon: Users, requiresAdmin: true },
      { href: '/admin/audit-logs', labelKey: 'adminAuditLogs', icon: ClipboardList, requiresAdmin: true },
    ],
  },
  {
    key: 'foundation',
    items: [
      { href: '/overview', labelKey: 'overview', icon: LayoutDashboard, requiresAdmin: true },
      { href: '/schema', labelKey: 'schema', icon: Database, requiresAdmin: true },
      { href: '/architecture', labelKey: 'architecture', icon: Layers, requiresAdmin: true },
    ],
  },
];

/**
 * Remaining Phase 2B navigation blueprint (documents module).
 */
export const PHASE2B_NAV_BLUEPRINT: NavGroup[] = [
  {
    key: 'campus',
    items: [
      { href: '/documents', labelKey: 'documents', icon: FileText, requiresAuth: true },
    ],
  },
];

const DRAWER_FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

interface SidebarProps {
  currentPath: string;
  onNavigate: (to: string) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  returnFocusRef?: RefObject<HTMLButtonElement | null>;
  activeAlertCount?: number;
  unreadNotificationCount?: number;
}

export function Sidebar({
  currentPath,
  onNavigate,
  mobileOpen,
  onCloseMobile,
  returnFocusRef,
  activeAlertCount = 0,
  unreadNotificationCount = 0,
}: SidebarProps) {
  const { isAuthenticated, user } = useAuth();
  const { t } = useI18n();
  const isAdmin = isAuthenticated && user?.role === 'admin';
  const asideRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const wasMobileOpenRef = useRef(false);

  useEffect(() => {
    if (!mobileOpen) {
      if (wasMobileOpenRef.current) {
        wasMobileOpenRef.current = false;
        returnFocusRef?.current?.focus();
      }
      return;
    }

    wasMobileOpenRef.current = true;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseMobile();
        return;
      }

      if (event.key === 'Tab' && asideRef.current) {
        const focusables = Array.from(
          asideRef.current.querySelectorAll<HTMLElement>(DRAWER_FOCUSABLE_SELECTOR),
        ).filter((el) => {
          if (el.getAttribute('aria-hidden') === 'true') return false;
          const style = window.getComputedStyle(el);
          return style.display !== 'none' && style.visibility !== 'hidden';
        });
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const currentIndex = active ? focusables.indexOf(active) : -1;
        const nextTarget = getNextFocusTrapTarget(focusables.length, currentIndex, event.shiftKey);

        if (nextTarget === 'container') {
          event.preventDefault();
          asideRef.current.focus();
        } else if (nextTarget >= 0) {
          event.preventDefault();
          focusables[nextTarget]?.focus();
        }
      }
    };

    const handleResize = () => {
      if (window.innerWidth >= 1024) {
        onCloseMobile();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileOpen, onCloseMobile, returnFocusRef]);

  const handleLinkClick = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    onNavigate(href);
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-[var(--bg-overlay)] lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        id="mobile-sidebar-drawer"
        ref={asideRef}
        role={mobileOpen ? 'dialog' : undefined}
        aria-modal={mobileOpen ? 'true' : undefined}
        aria-label={mobileOpen ? t.nav.mobileDrawerLabel : undefined}
        tabIndex={mobileOpen ? -1 : undefined}
        className={`fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] transition-transform duration-200 focus:outline-none lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-[var(--border-subtle)] px-5">
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
            className="inline-flex items-center gap-2.5 rounded text-left text-base font-semibold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
          >
            <span
              aria-hidden="true"
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent)] text-xs font-bold text-white"
            >
              C
            </span>
            <span>{t.brand.name}</span>
          </a>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onCloseMobile}
            aria-label={t.nav.closeMenu}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] lg:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label={t.nav.workspaceNavLabel}>
          {NAV_GROUPS.map((group) => {
            const visibleItems = group.items.filter((item) => {
              if (item.requiresAdmin) return isAdmin;
              if (item.allowedRoles && (!isAuthenticated || !user || !item.allowedRoles.includes(user.role))) {
                return false;
              }
              if (item.requiresAuth) return isAuthenticated;
              return true;
            });
            if (visibleItems.length === 0) return null;

            return (
              <div key={group.key}>
                <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t.nav.groups[group.key]}
                </p>
                <ul className="space-y-0.5">
                  {visibleItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = currentPath === item.href;
                    const itemCount =
                      item.href === '/alerts'
                        ? activeAlertCount
                        : item.href === '/notifications'
                          ? unreadNotificationCount
                          : 0;
                    const countLabel = itemCount > 99 ? '99+' : String(itemCount);
                    return (
                      <li key={item.href}>
                        <a
                          href={item.href}
                          aria-current={isActive ? 'page' : undefined}
                          onClick={(e) => handleLinkClick(e, item.href)}
                          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                            isActive
                              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isActive ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'
                            }`}
                          />
                          <span className="min-w-0 flex-1 truncate whitespace-nowrap">
                            {t.nav.items[item.labelKey]}
                          </span>
                          {itemCount > 0 && (
                            <span
                              className={`ml-auto rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums leading-none ${
                                item.href === '/alerts'
                                  ? 'bg-[var(--danger-bg)] text-[var(--danger-text)]'
                                  : 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                              }`}
                            >
                              {countLabel}
                            </span>
                          )}
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>

        <div className="space-y-3 border-t border-[var(--border-subtle)] px-4 py-4">
          <div className="px-1">
            <LanguageToggle />
          </div>

          {isAuthenticated && user ? (
            <a
              href="/profile"
              onClick={(e) => handleLinkClick(e, '/profile')}
              className="flex items-center gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--bg-surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <div
                aria-hidden="true"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-xs font-semibold text-[var(--accent-text)]"
              >
                {getInitials(user.fullName)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-[var(--text-primary)]">{user.fullName}</p>
                <p className="truncate text-[11px] text-[var(--text-muted)]">{t.roles[user.role]}</p>
              </div>
            </a>
          ) : (
            <div className="px-2">
              <p className="text-xs font-medium text-[var(--text-secondary)]">{t.brand.subtitle}</p>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{t.brand.stack}</p>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
