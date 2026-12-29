import { useCallback, useEffect, useState } from 'react';

export type ExistingRoutePath =
  | '/'
  | '/overview'
  | '/schema'
  | '/architecture'
  | '/account'
  | '/profile'
  | '/security'
  | '/admin/users'
  | '/admin/audit-logs';

export type Phase2BRoutePath =
  | '/dashboard/student'
  | '/dashboard/organizer'
  | '/dashboard/faculty'
  | '/dashboard/admin'
  | '/announcements'
  | '/notices'
  | '/alerts'
  | '/events'
  | '/communities'
  | '/teams'
  | '/documents'
  | '/notifications';

export type AppRoutePath = ExistingRoutePath | Phase2BRoutePath;

export const PHASE2B_ROUTE_PATHS: readonly Phase2BRoutePath[] = [
  '/dashboard/student',
  '/dashboard/organizer',
  '/dashboard/faculty',
  '/dashboard/admin',
  '/announcements',
  '/notices',
  '/alerts',
  '/events',
  '/communities',
  '/teams',
  '/documents',
  '/notifications',
];

export interface RouteState {
  pathname: string;
  search: string;
  searchParams: URLSearchParams;
}

export interface NavigateOptions {
  replace?: boolean;
}

/**
 * Ensures redirect targets (e.g. ?next=...) are strictly safe same-origin relative paths.
 * Blocks protocol-relative URLs (//evil.com), schemes (javascript:, https:), and backslashes.
 */
export function sanitizeInternalPath(raw: string | null | undefined, fallback = '/profile'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return fallback;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return fallback;
  if (/[\r\n]/.test(trimmed)) return fallback;

  try {
    const parsed = new URL(trimmed, 'http://local.invalid');
    if (parsed.origin !== 'http://local.invalid') return fallback;
    const normalized = `${parsed.pathname}${parsed.search}`;
    return normalized.startsWith('/') && !normalized.startsWith('//') ? normalized : fallback;
  } catch {
    return fallback;
  }
}

export function normalizePathname(pathname: string): string {
  if (!pathname || pathname === '/') return '/';
  const collapsed = pathname.replace(/\/+$/, '');
  return collapsed.length === 0 ? '/' : collapsed;
}

function readLocationState(): RouteState {
  if (typeof window === 'undefined') {
    return {
      pathname: '/',
      search: '',
      searchParams: new URLSearchParams(),
    };
  }
  const pathname = normalizePathname(window.location.pathname);
  const search = window.location.search;
  return {
    pathname,
    search,
    searchParams: new URLSearchParams(search),
  };
}

export function useRouter() {
  const [route, setRoute] = useState<RouteState>(readLocationState);

  useEffect(() => {
    const handlePopState = () => {
      setRoute(readLocationState());
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const navigate = useCallback((to: string, options: NavigateOptions = {}) => {
    if (typeof window === 'undefined') return;
    const safeTarget = sanitizeInternalPath(to, '/');
    const current = `${normalizePathname(window.location.pathname)}${window.location.search}`;

    if (options.replace) {
      window.history.replaceState(null, '', safeTarget);
    } else if (safeTarget !== current) {
      window.history.pushState(null, '', safeTarget);
    }

    setRoute(readLocationState());

    if (!options.replace) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  return {
    pathname: route.pathname,
    search: route.search,
    searchParams: route.searchParams,
    navigate,
  };
}
