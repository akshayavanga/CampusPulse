import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  ChevronDown,
  KeyRound,
  LogOut,
  Menu,
  Monitor,
  Moon,
  RefreshCw,
  Sun,
  UserCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme, type ThemePreference } from '../../context/ThemeContext.tsx';
import { useI18n } from '../../i18n/I18nContext.tsx';
import type { TranslationDictionary } from '../../i18n/types.ts';
import { getInitials } from '../../utils/format.ts';

interface TopBarProps {
  currentPath: string;
  onNavigate: (to: string) => void;
  isChecking: boolean;
  onRunCheck: () => void;
  onOpenMobileMenu: () => void;
  mobileMenuOpen: boolean;
  mobileMenuButtonRef: RefObject<HTMLButtonElement | null>;
}

type NavGroupKey = keyof TranslationDictionary['nav']['groups'];
type NavItemKey = keyof TranslationDictionary['nav']['items'];

const ROUTE_BREADCRUMBS: Record<string, { sectionKey?: NavGroupKey; titleKey: NavItemKey }> = {
  '/': { sectionKey: 'account', titleKey: 'account' },
  '/overview': { sectionKey: 'foundation', titleKey: 'overview' },
  '/schema': { sectionKey: 'foundation', titleKey: 'schema' },
  '/architecture': { sectionKey: 'foundation', titleKey: 'architecture' },
  '/dashboard/student': { sectionKey: 'dashboards', titleKey: 'studentDashboard' },
  '/dashboard/organizer': { sectionKey: 'dashboards', titleKey: 'organizerDashboard' },
  '/dashboard/faculty': { sectionKey: 'dashboards', titleKey: 'facultyDashboard' },
  '/dashboard/admin': { sectionKey: 'dashboards', titleKey: 'adminDashboard' },
  '/announcements': { sectionKey: 'communications', titleKey: 'announcements' },
  '/notices': { sectionKey: 'communications', titleKey: 'notices' },
  '/alerts': { sectionKey: 'communications', titleKey: 'alerts' },
  '/notifications': { sectionKey: 'communications', titleKey: 'notifications' },
  '/events': { sectionKey: 'campus', titleKey: 'events' },
  '/communities': { sectionKey: 'campus', titleKey: 'communities' },
  '/teams': { sectionKey: 'campus', titleKey: 'teams' },
  '/documents': { sectionKey: 'campus', titleKey: 'documents' },
  '/account': { sectionKey: 'account', titleKey: 'account' },
  '/profile': { sectionKey: 'account', titleKey: 'profile' },
  '/security': { sectionKey: 'account', titleKey: 'security' },
  '/admin/users': { sectionKey: 'administration', titleKey: 'adminUsers' },
  '/admin/audit-logs': { sectionKey: 'administration', titleKey: 'adminAuditLogs' },
};

const THEME_OPTIONS: ReadonlyArray<{
  value: ThemePreference;
  label: string;
  icon: typeof Sun;
}> = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

export function TopBar({
  currentPath,
  onNavigate,
  isChecking,
  onRunCheck,
  onOpenMobileMenu,
  mobileMenuOpen,
  mobileMenuButtonRef,
}: TopBarProps) {
  const { isAuthenticated, user, logout } = useAuth();
  const { theme, resolvedTheme, setTheme } = useTheme();
  const { t } = useI18n();

  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!themeMenuOpen && !profileMenuOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (themeMenuOpen && themeMenuRef.current && !themeMenuRef.current.contains(target)) {
        setThemeMenuOpen(false);
      }
      if (profileMenuOpen && profileMenuRef.current && !profileMenuRef.current.contains(target)) {
        setProfileMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setThemeMenuOpen(false);
        setProfileMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [themeMenuOpen, profileMenuOpen]);

  const resolvedCrumb: { sectionKey?: NavGroupKey; titleKey: NavItemKey } | undefined =
    currentPath === '/' && isAuthenticated && user
      ? {
          sectionKey: 'dashboards',
          titleKey:
            user.role === 'admin'
              ? 'adminDashboard'
              : user.role === 'faculty'
                ? 'facultyDashboard'
                : user.role === 'organizer'
                  ? 'organizerDashboard'
                  : 'studentDashboard',
        }
      : ROUTE_BREADCRUMBS[currentPath];
  const sectionLabel = resolvedCrumb?.sectionKey
    ? t.nav.groups[resolvedCrumb.sectionKey]
    : undefined;
  const titleLabel = resolvedCrumb ? t.nav.items[resolvedCrumb.titleKey] : t.nav.notFound;
  const showHealthButton = currentPath === '/overview' || currentPath === '/schema';

  const ThemeTriggerIcon =
    theme === 'system' ? Monitor : resolvedTheme === 'dark' ? Moon : Sun;

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 sm:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <button
          ref={mobileMenuButtonRef}
          type="button"
          onClick={onOpenMobileMenu}
          aria-label={t.nav.openMenu}
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-sidebar-drawer"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-transparent text-[var(--text-secondary)] hover:border-[var(--border-subtle)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] lg:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <Menu className="h-5 w-5" />
        </button>

        <nav aria-label={t.nav.breadcrumbLabel} className="flex min-w-0 items-center gap-2 text-sm">
          <span className="hidden whitespace-nowrap shrink-0 text-[var(--text-muted)] sm:inline">
            {t.brand.name}
          </span>
          {sectionLabel && (
            <>
              <span className="hidden text-[var(--border-strong)] sm:inline" aria-hidden="true">
                /
              </span>
              <span className="hidden whitespace-nowrap shrink-0 text-[var(--text-muted)] md:inline">
                {sectionLabel}
              </span>
            </>
          )}
          <span className="hidden text-[var(--border-strong)] sm:inline" aria-hidden="true">
            /
          </span>
          <span className="truncate font-semibold text-[var(--text-primary)]">{titleLabel}</span>
        </nav>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {showHealthButton && (
          <button
            type="button"
            onClick={onRunCheck}
            disabled={isChecking}
            className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg bg-[var(--accent)] px-3.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)] whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isChecking ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">
              {isChecking ? t.actions.checking : t.actions.checkHealth}
            </span>
          </button>
        )}

        {/* Theme switcher (light / dark / system) */}
        <div className="relative" ref={themeMenuRef}>
          <button
            type="button"
            onClick={() => {
              setProfileMenuOpen(false);
              setThemeMenuOpen((prev) => !prev);
            }}
            aria-label="Theme"
            aria-haspopup="menu"
            aria-expanded={themeMenuOpen}
            title={`Theme: ${theme}`}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <ThemeTriggerIcon className="h-4 w-4" aria-hidden="true" />
          </button>

          {themeMenuOpen && (
            <div
              role="menu"
              aria-label="Select color theme"
              className="absolute right-0 mt-2 w-36 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-[var(--shadow-md)]"
            >
              {THEME_OPTIONS.map((option) => {
                const Icon = option.icon;
                const active = theme === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    onClick={() => {
                      setTheme(option.value);
                      setThemeMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* User profile menu */}
        {isAuthenticated && user && (
          <div className="relative" ref={profileMenuRef}>
            <button
              type="button"
              onClick={() => {
                setThemeMenuOpen(false);
                setProfileMenuOpen((prev) => !prev);
              }}
              aria-haspopup="menu"
              aria-expanded={profileMenuOpen}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-1.5 pr-2.5 text-left transition-colors hover:bg-[var(--bg-surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <span
                aria-hidden="true"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--accent-soft)] text-[11px] font-semibold text-[var(--accent-text)]"
              >
                {getInitials(user.fullName)}
              </span>
              <span className="hidden max-w-[120px] truncate text-xs font-medium text-[var(--text-primary)] sm:inline">
                {user.fullName}
              </span>
              <ChevronDown
                className="hidden h-3.5 w-3.5 text-[var(--text-muted)] sm:inline"
                aria-hidden="true"
              />
            </button>

            {profileMenuOpen && (
              <div
                role="menu"
                aria-label={t.nav.items.account}
                className="absolute right-0 mt-2 w-56 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 shadow-[var(--shadow-md)]"
              >
                <div className="border-b border-[var(--border-subtle)] px-2.5 py-2 mb-1">
                  <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                    {user.fullName}
                  </p>
                  <p className="truncate text-[11px] text-[var(--text-muted)]">{user.email}</p>
                  <p className="mt-0.5 text-[11px] font-medium text-[var(--accent-text)]">
                    {t.roles[user.role]}
                  </p>
                </div>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    onNavigate('/profile');
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <UserCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.nav.items.profile}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    onNavigate('/security');
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.nav.items.security}</span>
                </button>

                <div className="my-1 border-t border-[var(--border-subtle)]" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    void logout();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--danger-text)]"
                >
                  <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.actions.signOut}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
