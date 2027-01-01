import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CalendarDays,
  Megaphone,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useI18n } from '../../i18n/I18nContext.tsx';
import { ApiClientError, fetchOrganizerDashboard } from '../../services/api.ts';
import type { OrganizerDashboardResponse } from '../../types/api.ts';
import { formatDateTime } from '../../utils/format.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { Card, CardHeader } from '../ui/Card.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { SkeletonCard } from '../ui/Skeleton.tsx';
import { StatCard } from '../ui/StatCard.tsx';

interface OrganizerDashboardViewProps {
  onNavigate: (to: string) => void;
}

export function OrganizerDashboardView({ onNavigate }: OrganizerDashboardViewProps) {
  const { token } = useAuth();
  const { t, localize } = useI18n();
  const [data, setData] = useState<OrganizerDashboardResponse | null>(null);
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
      const res = await fetchOrganizerDashboard(token);
      setData(res);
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
      <div className="flex flex-col gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-sm)] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-text)]">
            Club &amp; Event Workspace
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            {t.modules.dashboards.organizerTitle}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t.modules.dashboards.organizerSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => onNavigate('/events')} leftIcon={<CalendarDays className="h-3.5 w-3.5" />}>
            Manage Events
          </Button>
          <Button variant="secondary" size="sm" onClick={() => onNavigate('/communities')} leftIcon={<Users className="h-3.5 w-3.5" />}>
            Manage Clubs
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void loadDashboard()}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          >
            {t.actions.refresh}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label={t.modules.dashboards.managedCommunities}
          value={data.managedCommunitiesSummary.totalManaged}
          subtitle={`${data.managedCommunitiesSummary.totalMembers} ${t.modules.dashboards.membersCount}`}
          icon={<Users className="h-4 w-4" />}
          tone="accent"
        />
        <StatCard
          label={t.modules.dashboards.eventsSummary}
          value={data.eventsSummary.totalEvents}
          subtitle={`${data.eventsSummary.upcomingEvents} ${t.modules.events.upcoming.toLowerCase()}`}
          icon={<CalendarDays className="h-4 w-4" />}
          tone="info"
        />
        <StatCard
          label={t.modules.dashboards.registeredCount}
          value={data.registrationsSummary.totalRegistered}
          subtitle={`${data.registrationsSummary.totalAttended} ${t.modules.dashboards.attendedCount.toLowerCase()}`}
          icon={<Activity className="h-4 w-4" />}
          tone="success"
        />
        <StatCard
          label={t.modules.dashboards.capacityUtilization}
          value={
            data.registrationsSummary.capacityUtilizationPercent !== null
              ? `${data.registrationsSummary.capacityUtilizationPercent}%`
              : '—'
          }
          subtitle={
            data.registrationsSummary.totalCapacity !== null
              ? `${data.registrationsSummary.totalCapacity}`
              : t.modules.dashboards.unlimitedCapacity
          }
          icon={<CalendarDays className="h-4 w-4" />}
          tone="neutral"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card padding="md">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            {t.modules.dashboards.eventsSummary}
          </h2>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            {[
              { label: t.modules.dashboards.draftEvents, val: data.eventsSummary.draftEvents },
              { label: t.modules.dashboards.publishedEvents, val: data.eventsSummary.publishedEvents },
              { label: t.modules.dashboards.cancelledEvents, val: data.eventsSummary.cancelledEvents },
              { label: t.modules.dashboards.completedEvents, val: data.eventsSummary.completedEvents },
            ].map((entry) => (
              <div
                key={entry.label}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3"
              >
                <dt className="text-xs text-[var(--text-muted)]">{entry.label}</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums text-[var(--text-primary)]">
                  {entry.val}
                </dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card padding="md">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            {t.modules.dashboards.pendingActions}
          </h2>
          <ul className="mt-3 space-y-2.5 text-sm text-[var(--text-secondary)]">
            <li className="flex items-center justify-between">
              <span>{t.modules.dashboards.draftEvents}</span>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                {data.pendingActions.draftEventsCount}
              </span>
            </li>
            <li className="flex items-center justify-between">
              <span>{t.modules.dashboards.attendanceNeeded}</span>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                {data.pendingActions.upcomingEventsNeedingAttendanceCount}
              </span>
            </li>
            <li className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => onNavigate('/notices')}
                className="text-[var(--accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                {t.modules.dashboards.openNotices}
              </button>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                {data.pendingActions.pendingNoticesToAcknowledgeCount}
              </span>
            </li>
            <li className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => onNavigate('/alerts')}
                className="text-[var(--accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                {t.modules.dashboards.openAlerts}
              </button>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                {data.pendingActions.pendingAlertsToAcknowledgeCount}
              </span>
            </li>
            <li className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => onNavigate('/announcements')}
                className="text-[var(--accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                {t.modules.dashboards.unreadAnnouncements}
              </button>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                {data.pendingActions.unreadAnnouncementsCount}
              </span>
            </li>
          </ul>
          <div className="mt-3 border-t border-[var(--border-subtle)] pt-3">
            <button
              type="button"
              onClick={() => onNavigate('/teams')}
              className="text-xs font-medium text-[var(--accent-text)] hover:underline"
            >
              Open Teams &amp; Recruitment →
            </button>
          </div>
        </Card>

        <Card>
          <CardHeader
            title={t.modules.dashboards.managedCommunities}
            action={
              <button
                type="button"
                onClick={() => onNavigate('/communities')}
                className="text-xs font-medium text-[var(--accent-text)] hover:underline"
              >
                {t.modules.dashboards.viewAll}
              </button>
            }
          />
          {data.managedCommunitiesSummary.communities.length === 0 ? (
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title={t.status.empty}
              description={t.modules.dashboards.noCommunities}
              action={
                <Button size="sm" onClick={() => onNavigate('/communities')}>
                  Propose / Create Club
                </Button>
              }
            />
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {data.managedCommunitiesSummary.communities.map((comm) => (
                <li key={comm.id} className="px-5 py-4 hover:bg-[var(--bg-surface-hover)]">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <button
                        type="button"
                        onClick={() => onNavigate('/communities')}
                        className="text-left text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent-text)]"
                      >
                        {localize(comm.name, comm.nameTe)}
                      </button>
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                        {comm.category} · {comm.memberCount} {t.modules.dashboards.membersCount}
                      </p>
                    </div>
                    <Badge variant="neutral" className="capitalize">
                      {comm.managementRole}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title={t.modules.dashboards.managedEvents}
            action={
              <button
                type="button"
                onClick={() => onNavigate('/events')}
                className="text-xs font-medium text-[var(--accent-text)] hover:underline"
              >
                {t.modules.dashboards.viewAll}
              </button>
            }
          />
          {data.managedEvents.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="h-5 w-5" />}
              title={t.status.empty}
              description={t.modules.dashboards.noEvents}
              action={
                <Button size="sm" onClick={() => onNavigate('/events')}>
                  Create Event
                </Button>
              }
            />
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {data.managedEvents.map((ev) => (
                <li key={ev.id} className="px-5 py-4 hover:bg-[var(--bg-surface-hover)]">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <button
                        type="button"
                        onClick={() => onNavigate('/events')}
                        className="text-left text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent-text)]"
                      >
                        {localize(ev.title, ev.titleTe)}
                      </button>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        {ev.community ? localize(ev.community.name, ev.community.nameTe) : '—'} ·{' '}
                        {ev.location}
                      </p>
                      <p className="mt-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                        {formatDateTime(ev.startsAt)} · {ev.registeredCount}{' '}
                        {t.modules.dashboards.registeredCount.toLowerCase()} · {ev.waitlistedCount}{' '}
                        {t.modules.dashboards.waitlistedCount.toLowerCase()}
                      </p>
                    </div>
                    <Badge variant="neutral" className="capitalize">
                      {t.status[ev.status]}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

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
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
