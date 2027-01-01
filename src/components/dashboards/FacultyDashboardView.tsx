import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  BellRing,
  CalendarDays,
  CheckCircle2,
  Megaphone,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useI18n } from '../../i18n/I18nContext.tsx';
import {
  ApiClientError,
  fetchCommunities,
  fetchFacultyDashboard,
  type CommunityItem,
} from '../../services/api.ts';
import type { FacultyDashboardResponse } from '../../types/api.ts';
import { formatDateTime } from '../../utils/format.ts';
import { Button } from '../ui/Button.tsx';
import { Card, CardHeader } from '../ui/Card.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { SkeletonCard } from '../ui/Skeleton.tsx';
import { StatCard } from '../ui/StatCard.tsx';

interface FacultyDashboardViewProps {
  onNavigate: (to: string) => void;
}

export function FacultyDashboardView({ onNavigate }: FacultyDashboardViewProps) {
  const { token, user } = useAuth();
  const { t, localize } = useI18n();
  const isAdmin = user?.role === 'admin';

  const [deptInput, setDeptInput] = useState('');
  const [appliedDept, setAppliedDept] = useState<string | undefined>(undefined);
  const [data, setData] = useState<FacultyDashboardResponse | null>(null);
  const [pendingClubs, setPendingClubs] = useState<CommunityItem[]>([]);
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
      const [res, clubsRes] = await Promise.all([
        fetchFacultyDashboard(token, isAdmin ? appliedDept : undefined),
        fetchCommunities(token, { approvalStatus: 'pending', pageSize: 5 }).catch(() => null),
      ]);
      setData(res);
      setPendingClubs(clubsRes?.communities ?? []);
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
  }, [token, isAdmin, appliedDept, t.status.error]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleFilterSubmit = (event: FormEvent) => {
    event.preventDefault();
    setAppliedDept(deptInput.trim() || undefined);
  };

  if (isLoading) {
    return (
      <div className="space-y-6" aria-label={t.status.loading}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <SkeletonCard className="h-44" />
          <SkeletonCard className="h-44" />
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
            Faculty Oversight
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            {t.modules.dashboards.facultyTitle}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t.modules.dashboards.facultySubtitle}
          </p>
          <p className="mt-1.5 text-xs text-[var(--text-muted)]">
            {t.modules.dashboards.departmentScope}:{' '}
            <span className="font-medium text-[var(--text-primary)]">
              {data.department ?? t.modules.dashboards.allDepartments}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <form onSubmit={handleFilterSubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={deptInput}
                onChange={(e) => setDeptInput(e.target.value)}
                placeholder={t.modules.dashboards.filterDepartmentLabel}
                aria-label={t.modules.dashboards.filterDepartmentLabel}
                className="h-8 w-40 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20"
              />
              <Button type="submit" variant="secondary" size="sm">
                {t.modules.dashboards.applyFilter}
              </Button>
              {appliedDept && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setDeptInput('');
                    setAppliedDept(undefined);
                  }}
                >
                  {t.actions.clearFilters}
                </Button>
              )}
            </form>
          )}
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

      {pendingClubs.length > 0 && (
        <section className="flex flex-col gap-3 rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] p-4 text-[var(--warning-text)] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 text-xs">
            <Users className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">
                {pendingClubs.length} club {pendingClubs.length === 1 ? 'proposal' : 'proposals'} awaiting review
              </p>
              <p className="mt-0.5 opacity-85">
                {pendingClubs.map((c) => c.name).join(', ')}
              </p>
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={() => onNavigate('/communities')}>
            Review Proposals
          </Button>
        </section>
      )}

      {!isAdmin && !data.departmentAssigned && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 py-3 text-xs leading-relaxed text-[var(--warning-text)]"
        >
          {t.modules.dashboards.departmentUnassignedWarning}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label={t.modules.announcements.title}
          value={data.summary.totalDepartmentAnnouncements}
          subtitle={`${t.modules.dashboards.authoredAnnouncements}: ${data.summary.authoredAnnouncementsCount}`}
          icon={<Megaphone className="h-4 w-4" />}
          tone="accent"
        />
        <StatCard
          label={t.modules.dashboards.activeNotices}
          value={data.summary.activeDepartmentNoticesCount}
          subtitle={`${t.modules.dashboards.authoredNotices}: ${data.summary.authoredNoticesCount}`}
          icon={<BellRing className="h-4 w-4" />}
          tone="info"
        />
        <StatCard
          label={t.modules.dashboards.activeAlerts}
          value={data.summary.activeDepartmentAlertsCount}
          subtitle={`${t.modules.dashboards.authoredAlerts}: ${data.summary.authoredAlertsCount}`}
          icon={<ShieldAlert className="h-4 w-4" />}
          tone={data.summary.activeDepartmentAlertsCount > 0 ? 'danger' : 'neutral'}
        />
        <StatCard
          label={t.modules.dashboards.upcomingEvents}
          value={data.summary.upcomingActivitiesCount}
          subtitle={`${t.modules.dashboards.unreadNotifications}: ${data.unreadNotificationsCount}`}
          icon={<CalendarDays className="h-4 w-4" />}
          tone="success"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title={t.modules.dashboards.noticeComplianceTitle}
            action={
              <button
                type="button"
                onClick={() => onNavigate('/notices')}
                className="text-xs font-medium text-[var(--accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                {t.modules.dashboards.viewAll}
              </button>
            }
          />
          {data.acknowledgementSummaries.notices.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="h-5 w-5" />}
              title={t.status.empty}
              description={t.modules.dashboards.noComplianceItems}
            />
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {data.acknowledgementSummaries.notices.map((n) => (
                <li key={n.id} className="px-5 py-4 hover:bg-[var(--bg-surface-hover)]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {localize(n.title, n.titleTe)}
                    </span>
                    <span className="shrink-0 text-xs font-semibold tabular-nums text-[var(--accent-text)]">
                      {n.complianceRate}%
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface-muted)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent)]"
                      style={{ width: `${Math.min(100, Math.max(0, n.complianceRate))}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                    {n.acknowledgedCount} / {n.totalEligible} {t.modules.dashboards.eligibleUsersLabel} ·{' '}
                    {n.pendingCount} {t.modules.dashboards.compliancePendingLabel}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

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
          {data.acknowledgementSummaries.alerts.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="h-5 w-5" />}
              title={t.status.empty}
              description={t.modules.dashboards.noComplianceItems}
            />
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {data.acknowledgementSummaries.alerts.map((a) => (
                <li key={a.id} className="px-5 py-4 hover:bg-[var(--bg-surface-hover)]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {localize(a.title, a.titleTe)}
                    </span>
                    <span className="shrink-0 text-xs font-semibold tabular-nums text-[var(--danger-text)]">
                      {a.complianceRate}%
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface-muted)]">
                    <div
                      className="h-full rounded-full bg-rose-500"
                      style={{ width: `${Math.min(100, Math.max(0, a.complianceRate))}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                    {a.acknowledgedTotal} / {a.totalTargeted} {t.modules.dashboards.eligibleUsersLabel} ·{' '}
                    {a.safeCount} {t.status.safe.toLowerCase()} · {a.needHelpCount}{' '}
                    {t.status.needHelp.toLowerCase()}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title={t.modules.dashboards.recentAnnouncements}
            action={
              <button
                type="button"
                onClick={() => onNavigate('/announcements')}
                className="text-xs font-medium text-[var(--accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                {t.modules.dashboards.viewAll}
              </button>
            }
          />
          {data.announcements.length === 0 ? (
            <EmptyState
              icon={<Megaphone className="h-5 w-5" />}
              title={t.status.empty}
              description={t.modules.dashboards.noAnnouncements}
            />
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {data.announcements.map((item) => (
                <li key={item.id} className="px-5 py-4 hover:bg-[var(--bg-surface-hover)]">
                  <button
                    type="button"
                    onClick={() => onNavigate(`/announcements?id=${item.id}`)}
                    className="text-left text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    {localize(item.title, item.titleTe)}
                  </button>
                  <p className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
                    {item.category} · {formatDateTime(item.publishedAt)}
                    {item.readCount !== null
                      ? ` · ${item.readCount} ${t.modules.announcements.readCountLabel}`
                      : ''}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title={t.modules.dashboards.upcomingEventsSection} />
          {data.upcomingActivities.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="h-5 w-5" />}
              title={t.status.empty}
              description={t.modules.dashboards.noEvents}
            />
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {data.upcomingActivities.map((ev) => (
                <li key={ev.id} className="px-5 py-4 hover:bg-[var(--bg-surface-hover)]">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    {localize(ev.title, ev.titleTe)}
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    {localize(ev.community.name, ev.community.nameTe)} · {ev.location}
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                    {formatDateTime(ev.startsAt)} · {ev.registeredCount}
                    {ev.capacity !== null ? ` / ${ev.capacity}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-[var(--border-subtle)] px-5 py-2.5 text-[11px] text-[var(--text-muted)]">
            {t.modules.dashboards.readSummaryNote}
          </div>
        </Card>
      </div>

      <Card padding="md">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          {t.modules.dashboards.quickLinksTitle}
        </h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() => onNavigate('/announcements')}
            leftIcon={<Megaphone className="h-3.5 w-3.5" />}
          >
            {t.modules.dashboards.openAnnouncements}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onNavigate('/notices')}
            leftIcon={<BellRing className="h-3.5 w-3.5" />}
          >
            {t.modules.dashboards.openNotices}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onNavigate('/alerts')}
            leftIcon={<ShieldAlert className="h-3.5 w-3.5" />}
          >
            {t.modules.dashboards.openAlerts}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onNavigate('/communities')}
            leftIcon={<Users className="h-3.5 w-3.5" />}
          >
            Review Clubs
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onNavigate('/events')}
            leftIcon={<CalendarDays className="h-3.5 w-3.5" />}
          >
            Oversee Events
          </Button>
        </div>
      </Card>
    </div>
  );
}
