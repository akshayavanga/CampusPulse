import { useCallback, useEffect, useState } from 'react';
import {
  BellRing,
  CalendarDays,
  ClipboardList,
  Database,
  Layers,
  LayoutDashboard,
  Megaphone,
  RefreshCw,
  ShieldAlert,
  Users,
  UsersRound,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useI18n } from '../../i18n/I18nContext.tsx';
import { ApiClientError, fetchAdminDashboard, fetchCommunities } from '../../services/api.ts';
import type { AdminDashboardResponse, UserRole } from '../../types/api.ts';
import { AUDIT_ACTION_LABELS, formatDateTime } from '../../utils/format.ts';
import { Button } from '../ui/Button.tsx';
import { Card, CardHeader } from '../ui/Card.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { SkeletonCard } from '../ui/Skeleton.tsx';
import { StatCard } from '../ui/StatCard.tsx';

interface AdminDashboardViewProps {
  onNavigate: (to: string) => void;
}

const ROLE_ORDER: readonly UserRole[] = ['student', 'organizer', 'faculty', 'admin'];

export function AdminDashboardView({ onNavigate }: AdminDashboardViewProps) {
  const { token } = useAuth();
  const { t, localize } = useI18n();
  const [data, setData] = useState<AdminDashboardResponse | null>(null);
  const [pendingClubsCount, setPendingClubsCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);

  const loadDashboard = useCallback(async () => {
    if (!token) return;
    setIsLoading(true);
    setError(null);
    setErrorStatus(null);
    setErrorCode(undefined);
    try {
      const [res, pendingRes] = await Promise.all([
        fetchAdminDashboard(token),
        fetchCommunities(token, { approvalStatus: 'pending', pageSize: 1 }).catch(() => null),
      ]);
      setData(res);
      setPendingClubsCount(pendingRes?.pagination.total ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.status.error);
      if (err instanceof ApiClientError) {
        setErrorStatus(err.status);
        setErrorCode(err.code);
      }
      setData(null);
    } finally {
      setIsLoading(false);
    }
  }, [token, t.status.error]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  if (isLoading) {
    return (
      <div className="space-y-6" aria-label={t.status.loading}>
        {pendingClubsCount > 0 && (
        <section className="flex flex-col gap-3 rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] p-4 text-[var(--warning-text)] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5 text-xs font-semibold">
            <Users className="h-4 w-4 shrink-0" />
            <span>
              {pendingClubsCount} pending club {pendingClubsCount === 1 ? 'proposal' : 'proposals'} need approval
            </span>
          </div>
          <Button variant="secondary" size="sm" onClick={() => onNavigate('/communities')}>
            Review Pending Clubs
          </Button>
        </section>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
        <div className="grid gap-6 lg:grid-cols-3">
          <SkeletonCard className="h-40" />
          <SkeletonCard className="h-40" />
          <SkeletonCard className="h-40" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card padding="md">
        <EmptyState
          icon={<ShieldAlert className="h-5 w-5" />}
          title={
            errorStatus === 403
              ? t.modules.accessDenied.title
              : errorCode === 'SCHEMA_MIGRATION_PENDING'
                ? t.modules.migrationBanner.title
                : t.status.error
          }
          description={error ?? t.status.error}
          action={
            <Button variant="secondary" size="sm" onClick={() => void loadDashboard()}>
              {t.actions.retry}
            </Button>
          }
        />
      </Card>
    );
  }

  return (
    <div className="animate-cp-fade-in space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-sm)] sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-text)]">
            Campus Administration
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            {t.modules.dashboards.adminTitle}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t.modules.dashboards.adminSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onNavigate('/admin/users')}
            leftIcon={<Users className="h-3.5 w-3.5" />}
          >
            {t.modules.dashboards.goToUsers}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onNavigate('/admin/audit-logs')}
            leftIcon={<ClipboardList className="h-3.5 w-3.5" />}
          >
            {t.modules.dashboards.goToAuditLogs}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadDashboard()}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          >
            {t.actions.refresh}
          </Button>
        </div>
      </div>

      {pendingClubsCount > 0 && (
        <section className="flex flex-col gap-3 rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] p-4 text-[var(--warning-text)] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5 text-xs font-semibold">
            <Users className="h-4 w-4 shrink-0" />
            <span>
              {pendingClubsCount} pending club {pendingClubsCount === 1 ? 'proposal' : 'proposals'} need approval
            </span>
          </div>
          <Button variant="secondary" size="sm" onClick={() => onNavigate('/communities')}>
            Review Pending Clubs
          </Button>
        </section>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label={t.modules.dashboards.usersSummaryTitle}
          value={data.usersSummary.total}
          subtitle={`${data.usersSummary.active} ${t.modules.dashboards.activeUsers.toLowerCase()} · ${data.usersSummary.inactive} ${t.modules.dashboards.inactiveUsers.toLowerCase()}`}
          icon={<Users className="h-4 w-4" />}
          tone="accent"
        />
        <StatCard
          label={t.modules.dashboards.activeAlerts}
          value={data.alertsSummary.activeCount}
          subtitle={`${data.alertsSummary.criticalActiveCount} ${t.modules.dashboards.criticalActive.toLowerCase()} · ${data.alertsSummary.highActiveCount} ${t.modules.dashboards.highActive.toLowerCase()}`}
          icon={<ShieldAlert className="h-4 w-4" />}
          tone={data.alertsSummary.activeCount > 0 ? 'danger' : 'neutral'}
        />
        <StatCard
          label={t.modules.announcements.title}
          value={data.announcementsSummary.active}
          subtitle={`${data.announcementsSummary.pinned} ${t.modules.dashboards.pinnedAnnouncements.toLowerCase()} · ${data.announcementsSummary.archived} ${t.status.archived.toLowerCase()}`}
          icon={<Megaphone className="h-4 w-4" />}
          tone="info"
        />
        <StatCard
          label={t.modules.dashboards.activeNotices}
          value={data.noticesSummary.active}
          subtitle={`${data.noticesSummary.requiresAcknowledgementActive} ${t.modules.dashboards.requiresAckActive.toLowerCase()} · ${data.noticesSummary.expired} ${t.modules.dashboards.expiredNotices.toLowerCase()}`}
          icon={<BellRing className="h-4 w-4" />}
          tone="warning"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card padding="md">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            {t.modules.dashboards.roleDistribution}
          </h2>
          <dl className="mt-4 space-y-2.5 text-sm">
            {ROLE_ORDER.map((role) => (
              <div key={role} className="flex items-center justify-between">
                <dt className="text-[var(--text-secondary)]">{t.roles[role]}</dt>
                <dd className="font-semibold tabular-nums text-[var(--text-primary)]">
                  {data.usersSummary.byRole[role] ?? 0}
                </dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card padding="md">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            {t.modules.dashboards.communitiesOverview}
          </h2>
          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-[var(--text-secondary)]">{t.status.all}</dt>
              <dd className="font-semibold tabular-nums text-[var(--text-primary)]">
                {data.communitiesSummary.total}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[var(--text-secondary)]">{t.modules.dashboards.activeUsers}</dt>
              <dd className="font-semibold tabular-nums text-[var(--text-primary)]">
                {data.communitiesSummary.active}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[var(--text-secondary)]">{t.modules.dashboards.inactiveUsers}</dt>
              <dd className="font-semibold tabular-nums text-[var(--text-primary)]">
                {data.communitiesSummary.inactive}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[var(--text-secondary)]">{t.modules.dashboards.publicCommunities}</dt>
              <dd className="font-semibold tabular-nums text-[var(--text-primary)]">
                {data.communitiesSummary.publicCount}
              </dd>
            </div>
          </dl>
        </Card>

        <Card padding="md">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            {t.modules.dashboards.eventsOverview}
          </h2>
          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-[var(--text-secondary)]">{t.modules.dashboards.upcomingEvents}</dt>
              <dd className="font-semibold tabular-nums text-[var(--text-primary)]">
                {data.eventsSummary.upcoming}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[var(--text-secondary)]">{t.modules.dashboards.publishedEvents}</dt>
              <dd className="font-semibold tabular-nums text-[var(--text-primary)]">
                {data.eventsSummary.published}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[var(--text-secondary)]">{t.modules.dashboards.registeredCount}</dt>
              <dd className="font-semibold tabular-nums text-[var(--text-primary)]">
                {data.eventsSummary.totalRegistrations}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[var(--text-secondary)]">{t.modules.dashboards.attendedCount}</dt>
              <dd className="font-semibold tabular-nums text-[var(--text-primary)]">
                {data.eventsSummary.totalAttended}
              </dd>
            </div>
          </dl>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title={t.modules.dashboards.alertComplianceTitle}
            action={
              <button
                type="button"
                onClick={() => onNavigate('/alerts')}
                className="text-xs font-medium text-[var(--accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                {t.modules.dashboards.viewAll}
              </button>
            }
          />
          {data.alertsSummary.activeAlerts.length === 0 ? (
            <EmptyState
              icon={<ShieldAlert className="h-5 w-5" />}
              title={t.status.active}
              description={t.modules.dashboards.noAlerts}
            />
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {data.alertsSummary.activeAlerts.map((alert) => (
                <li key={alert.id} className="px-5 py-4 hover:bg-[var(--bg-surface-hover)]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {localize(alert.title, alert.titleTe)}
                    </span>
                    <span className="shrink-0 text-xs font-semibold tabular-nums text-[var(--danger-text)]">
                      {alert.complianceSummary.complianceRate}%
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface-muted)]">
                    <div
                      className="h-full rounded-full bg-rose-500"
                      style={{
                        width: `${Math.min(100, Math.max(0, alert.complianceSummary.complianceRate))}%`,
                      }}
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                    {alert.complianceSummary.acknowledgedTotal} / {alert.complianceSummary.totalTargeted}{' '}
                    {t.modules.dashboards.eligibleUsersLabel} ·{' '}
                    {alert.targetDepartment ?? t.modules.alerts.campusWide}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title={t.modules.dashboards.recentAuditActivity}
            action={
              <button
                type="button"
                onClick={() => onNavigate('/admin/audit-logs')}
                className="text-xs font-medium text-[var(--accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                {t.modules.dashboards.viewAll}
              </button>
            }
          />
          {data.recentAdministrativeActivity.length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="h-5 w-5" />}
              title={t.status.empty}
              description={t.modules.dashboards.noAuditActivity}
            />
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {data.recentAdministrativeActivity.map((entry) => (
                <li key={entry.id} className="px-5 py-3.5 hover:bg-[var(--bg-surface-hover)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {AUDIT_ACTION_LABELS[entry.action] ?? entry.action}
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                      {formatDateTime(entry.createdAt)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    {entry.actor ? `${entry.actor.fullName} (${t.roles[entry.actor.role]})` : '—'} ·{' '}
                    {entry.resourceType}
                    {entry.resourceId ? ` #${entry.resourceId}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card padding="md">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t.modules.dashboards.quickLinksTitle}
            </h2>
            {data.unimplementedModules.length > 0 && (
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {t.modules.dashboards.pendingModulesNote} {data.unimplementedModules.join(', ')}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => onNavigate('/communities')} leftIcon={<Users className="h-3.5 w-3.5" />}>
              Clubs
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('/events')} leftIcon={<CalendarDays className="h-3.5 w-3.5" />}>
              Events
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('/teams')} leftIcon={<UsersRound className="h-3.5 w-3.5" />}>
              Teams
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('/announcements')}>
              {t.modules.dashboards.openAnnouncements}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('/overview')} leftIcon={<LayoutDashboard className="h-3.5 w-3.5" />}>
              System Overview
            </Button>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('/schema')} leftIcon={<Database className="h-3.5 w-3.5" />}>
              DB Schema
            </Button>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('/architecture')} leftIcon={<Layers className="h-3.5 w-3.5" />}>
              Architecture
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
