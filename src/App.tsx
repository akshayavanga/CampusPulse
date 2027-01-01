import { useCallback, useEffect, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { ActiveAlertBanner } from './components/alerts/ActiveAlertBanner.tsx';
import { AlertsView } from './components/alerts/AlertsView.tsx';
import { AnnouncementsView } from './components/announcements/AnnouncementsView.tsx';
import { AdminUsersView } from './components/admin/AdminUsersView.tsx';
import { AuditLogsView } from './components/admin/AuditLogsView.tsx';
import { AccountView } from './components/auth/AccountView.tsx';
import { AdminDashboardView } from './components/dashboards/AdminDashboardView.tsx';
import { CommunitiesView } from './components/communities/CommunitiesView.tsx';
import { EventsView } from './components/events/EventsView.tsx';
import { FacultyDashboardView } from './components/dashboards/FacultyDashboardView.tsx';
import { OrganizerDashboardView } from './components/dashboards/OrganizerDashboardView.tsx';
import { StudentDashboardView } from './components/dashboards/StudentDashboardView.tsx';
import { TeamsView } from './components/teams/TeamsView.tsx';
import { AccessDeniedView } from './components/layout/AccessDeniedView.tsx';
import { NotFoundView } from './components/layout/NotFoundView.tsx';
import { Sidebar } from './components/layout/Sidebar.tsx';
import { TopBar } from './components/layout/TopBar.tsx';
import { NoticesView } from './components/notices/NoticesView.tsx';
import { NotificationsView } from './components/notifications/NotificationsView.tsx';
import { ArchitectureMap } from './components/overview/ArchitectureMap.tsx';
import { SchemaExplorer } from './components/overview/SchemaExplorer.tsx';
import { StatusSummary } from './components/overview/StatusSummary.tsx';
import { ProfileView } from './components/profile/ProfileView.tsx';
import { SecurityView } from './components/security/SecurityView.tsx';
import { ToastProvider } from './components/ui/ToastProvider.tsx';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { useCommunicationsPolling } from './hooks/useCommunicationsPolling.ts';
import { useRouter } from './hooks/useRouter.ts';
import { useI18n } from './i18n/I18nContext.tsx';
import { fetchHealthCheck, fetchSchemaOverview } from './services/api.ts';
import type { HealthCheckResponse, SchemaOverviewResponse, UserRole } from './types/api.ts';

const PROTECTED_ROUTES = new Set([
  '/dashboard/student',
  '/dashboard/organizer',
  '/dashboard/faculty',
  '/dashboard/admin',
  '/events',
  '/communities',
  '/teams',
  '/announcements',
  '/profile',
  '/security',
  '/alerts',
  '/notices',
  '/notifications',
  '/admin/users',
  '/admin/audit-logs',
  '/overview',
  '/schema',
  '/architecture',
]);
const ADMIN_ROUTES = new Set([
  '/dashboard/admin',
  '/admin/users',
  '/admin/audit-logs',
  '/overview',
  '/schema',
  '/architecture',
]);
const STUDENT_DASHBOARD_ROLES = new Set<UserRole>(['student', 'organizer', 'admin']);
const ORGANIZER_DASHBOARD_ROLES = new Set<UserRole>(['organizer', 'admin']);
const FACULTY_DASHBOARD_ROLES = new Set<UserRole>(['faculty', 'admin']);

function WorkspaceShell() {
  const { pathname, search, searchParams, navigate } = useRouter();
  const { isAuthenticated, user, token } = useAuth();
  const { t } = useI18n();
  const comms = useCommunicationsPolling();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuButtonRef = useRef<HTMLButtonElement | null>(null);

  const [health, setHealth] = useState<HealthCheckResponse | null>(null);
  const [schema, setSchema] = useState<SchemaOverviewResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [schemaError, setSchemaError] = useState<string | null>(null);

  const isAdmin = isAuthenticated && user?.role === 'admin';

  const runDiagnostics = useCallback(async () => {
    if (!isAdmin || !token) return;
    setIsLoading(true);
    setHealthError(null);
    setSchemaError(null);

    const [healthResult, schemaResult] = await Promise.allSettled([
      fetchHealthCheck(),
      fetchSchemaOverview(token),
    ]);

    if (healthResult.status === 'fulfilled') {
      setHealth(healthResult.value);
    } else {
      setHealth(null);
      setHealthError(
        healthResult.reason instanceof Error
          ? healthResult.reason.message
          : 'Could not reach the Express backend.',
      );
    }

    if (schemaResult.status === 'fulfilled') {
      setSchema(schemaResult.value);
    } else {
      setSchema(null);
      setSchemaError(
        schemaResult.reason instanceof Error
          ? schemaResult.reason.message
          : 'Could not load the PostgreSQL schema overview.',
      );
    }

    setIsLoading(false);
  }, [isAdmin, token]);

  useEffect(() => {
    if (isAdmin && token) {
      void runDiagnostics();
    } else {
      setHealth(null);
      setSchema(null);
    }
  }, [isAdmin, token, runDiagnostics]);

  // Redirect unauthenticated users from protected routes to /account?next=...
  useEffect(() => {
    if (!isAuthenticated && PROTECTED_ROUTES.has(pathname)) {
      const target = `${pathname}${search}`;
      navigate(`/account?next=${encodeURIComponent(target)}`, { replace: true });
    }
  }, [isAuthenticated, pathname, search, navigate]);

  const renderContent = () => {
    if (pathname === '/') {
      if (!isAuthenticated || !user) {
        return <AccountView nextPath={searchParams.get('next')} onNavigate={navigate} />;
      }
      if (user.role === 'admin') {
        return <AdminDashboardView onNavigate={navigate} />;
      }
      if (user.role === 'faculty') {
        return <FacultyDashboardView onNavigate={navigate} />;
      }
      if (user.role === 'organizer') {
        return <OrganizerDashboardView onNavigate={navigate} />;
      }
      return <StudentDashboardView onNavigate={navigate} />;
    }

    if (pathname === '/account') {
      return <AccountView nextPath={searchParams.get('next')} onNavigate={navigate} />;
    }

    if (PROTECTED_ROUTES.has(pathname) && !isAuthenticated) {
      return null;
    }

    if (ADMIN_ROUTES.has(pathname) && user?.role !== 'admin') {
      return <AccessDeniedView requiredRoleLabel={t.roles.admin} onNavigate={navigate} />;
    }

    if (pathname === '/overview') {
      return (
        <StatusSummary
          health={health}
          schema={schema}
          isLoading={isLoading}
          error={healthError}
          onRetry={() => void runDiagnostics()}
        />
      );
    }

    if (pathname === '/schema') {
      return (
        <SchemaExplorer
          schema={schema}
          isLoading={isLoading}
          error={schemaError}
          onRetry={() => void runDiagnostics()}
        />
      );
    }

    if (pathname === '/architecture') {
      return <ArchitectureMap />;
    }

    if (pathname === '/events') {
      return <EventsView />;
    }

    if (pathname === '/communities') {
      return <CommunitiesView />;
    }

    if (pathname === '/teams') {
      return <TeamsView />;
    }

    if (pathname === '/dashboard/student') {
      if (!user || !STUDENT_DASHBOARD_ROLES.has(user.role)) {
        return (
          <AccessDeniedView
            requiredRoleLabel={`${t.roles.student} / ${t.roles.organizer}`}
            onNavigate={navigate}
          />
        );
      }
      return <StudentDashboardView onNavigate={navigate} />;
    }

    if (pathname === '/dashboard/organizer') {
      if (!user || !ORGANIZER_DASHBOARD_ROLES.has(user.role)) {
        return <AccessDeniedView requiredRoleLabel={t.roles.organizer} onNavigate={navigate} />;
      }
      return <OrganizerDashboardView onNavigate={navigate} />;
    }

    if (pathname === '/dashboard/faculty') {
      if (!user || !FACULTY_DASHBOARD_ROLES.has(user.role)) {
        return <AccessDeniedView requiredRoleLabel={t.roles.faculty} onNavigate={navigate} />;
      }
      return <FacultyDashboardView onNavigate={navigate} />;
    }

    if (pathname === '/dashboard/admin') {
      return <AdminDashboardView onNavigate={navigate} />;
    }

    if (pathname === '/announcements') {
      const rawId = searchParams.get('id');
      const parsedId = rawId && /^\d+$/.test(rawId) ? Number(rawId) : null;
      return <AnnouncementsView initialAnnouncementId={parsedId && parsedId > 0 ? parsedId : null} />;
    }

    if (pathname === '/profile') {
      return <ProfileView onNavigate={navigate} />;
    }

    if (pathname === '/security') {
      return <SecurityView />;
    }

    if (pathname === '/alerts') {
      return <AlertsView onMutated={comms.refreshNow} />;
    }

    if (pathname === '/notices') {
      return <NoticesView onMutated={comms.refreshNow} />;
    }

    if (pathname === '/notifications') {
      return (
        <NotificationsView
          onNavigate={navigate}
          onUnreadCountChanged={comms.refreshNow}
        />
      );
    }

    if (pathname === '/admin/users') {
      return <AdminUsersView />;
    }

    if (pathname === '/admin/audit-logs') {
      return <AuditLogsView />;
    }

    return <NotFoundView pathname={pathname} onNavigate={navigate} />;
  };

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <Sidebar
        currentPath={pathname}
        onNavigate={navigate}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        returnFocusRef={mobileMenuButtonRef}
        activeAlertCount={comms.totalActiveAlerts}
        unreadNotificationCount={comms.unreadCount}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          currentPath={pathname}
          onNavigate={navigate}
          isChecking={isLoading}
          onRunCheck={() => void runDiagnostics()}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          mobileMenuOpen={mobileMenuOpen}
          mobileMenuButtonRef={mobileMenuButtonRef}
        />

        {isAuthenticated && comms.migrationPending && (
          <div
            role="status"
            aria-live="polite"
            className="border-b border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 py-2.5 text-[var(--warning-text)] sm:px-8"
          >
            <div className="mx-auto flex w-full max-w-6xl items-start gap-2.5 text-xs leading-relaxed">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                <span className="font-semibold">{t.modules.migrationBanner.title}:</span>{' '}
                {t.modules.migrationBanner.description}
              </p>
            </div>
          </div>
        )}

        {isAuthenticated && (
          <ActiveAlertBanner
            alerts={comms.activeAlerts}
            totalActive={comms.totalActiveAlerts}
            currentPath={pathname}
            onNavigate={navigate}
            onUpdated={comms.refreshNow}
          />
        )}

        <main className="flex-1 px-4 py-8 sm:px-8">
          <div className="mx-auto w-full max-w-6xl">{renderContent()}</div>
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <WorkspaceShell />
      </ToastProvider>
    </AuthProvider>
  );
}
