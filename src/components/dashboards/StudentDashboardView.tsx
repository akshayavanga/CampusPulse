import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Bell,
  BellRing,
  CalendarDays,
  CheckCircle2,
  Megaphone,
  RefreshCw,
  ShieldAlert,
  Users,
  UsersRound,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { sanitizeInternalPath } from '../../hooks/useRouter.ts';
import { useI18n } from '../../i18n/I18nContext.tsx';
import { ApiClientError, fetchStudentDashboard } from '../../services/api.ts';
import type { AlertSeverity, NoticePriority, StudentDashboardResponse } from '../../types/api.ts';
import { formatDateTime } from '../../utils/format.ts';
import { Badge, type BadgeVariant } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { Card, CardHeader } from '../ui/Card.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { SkeletonCard } from '../ui/Skeleton.tsx';
import { StatCard } from '../ui/StatCard.tsx';

interface StudentDashboardViewProps {
  onNavigate: (to: string) => void;
}

const SEVERITY_VARIANT: Record<AlertSeverity, BadgeVariant> = {
  critical: 'danger',
  high: 'warning',
  medium: 'accent',
  low: 'neutral',
};

const PRIORITY_VARIANT: Record<NoticePriority, BadgeVariant> = {
  urgent: 'danger',
  high: 'warning',
  normal: 'accent',
  low: 'neutral',
};

export function StudentDashboardView({ onNavigate }: StudentDashboardViewProps) {
  const { token, user } = useAuth();
  const { t, localize } = useI18n();
  const [data, setData] = useState<StudentDashboardResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const firstName = user?.fullName?.trim().split(/\s+/)[0] || '';

  const loadDashboard = useCallback(async () => {
    if (!token) return;
    setIsLoading(true);
    setError(null);
    setErrorStatus(null);
    setErrorCode(undefined);
    try {
      const res = await fetchStudentDashboard(token);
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
            {t.modules.dashboards.studentTitle}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            {firstName ? `Welcome back, ${firstName}` : t.modules.dashboards.studentTitle}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t.modules.dashboards.studentSubtitle}
          </p>
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            {data.profile.department ?? t.modules.announcements.campusWide} ·{' '}
            {data.profile.graduationYear ?? t.modules.announcements.allYears}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => onNavigate('/events')} leftIcon={<CalendarDays className="h-3.5 w-3.5" />}>
            {t.nav.items.events}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => onNavigate('/communities')} leftIcon={<Users className="h-3.5 w-3.5" />}>
            {t.nav.items.communities}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => onNavigate('/teams')} leftIcon={<UsersRound className="h-3.5 w-3.5" />}>
            {t.nav.items.teams}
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

      {/* Campus Collaboration Quick Shortcuts */}
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          {
            href: '/communities',
            title: t.nav.items.communities,
            desc: 'Discover clubs, join communities, and follow pinned club posts.',
            icon: Users,
            tone: 'bg-[var(--accent-soft)] text-[var(--accent-text)]',
          },
          {
            href: '/events',
            title: t.nav.items.events,
            desc: 'Reserve seats, track waitlists, and manage your registrations.',
            icon: CalendarDays,
            tone: 'bg-[var(--success-bg)] text-[var(--success-text)]',
          },
          {
            href: '/teams',
            title: t.nav.items.teams,
            desc: 'Find project or hackathon teammates filtered by required skills.',
            icon: UsersRound,
            tone: 'bg-[var(--info-bg)] text-[var(--info-text)]',
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.href}
              type="button"
              onClick={() => onNavigate(item.href)}
              className="group flex items-start gap-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left shadow-[var(--shadow-sm)] transition-all duration-150 hover:border-[var(--accent)]/60 hover:shadow-[var(--shadow-card-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${item.tone}`}>
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2 text-sm font-semibold text-[var(--text-primary)]">
                  <span>{item.title}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent-text)]" />
                </span>
                <span className="mt-1 block text-xs leading-relaxed text-[var(--text-muted)]">
                  {item.desc}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label={t.modules.dashboards.unreadAnnouncements}
          value={data.unreadAnnouncementsCount}
          tone="accent"
          icon={<Megaphone className="h-4 w-4" />}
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
        <StatCard
          label={t.modules.dashboards.unreadNotifications}
          value={data.unreadNotificationsCount}
          tone="info"
          icon={<Bell className="h-4 w-4" />}
          action={
            <button
              type="button"
              onClick={() => onNavigate('/notifications')}
              className="text-xs font-medium text-[var(--accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              {t.modules.dashboards.viewAll}
            </button>
          }
        />
        <StatCard
          label={t.modules.dashboards.activeAlerts}
          value={data.activeAlertsCount}
          tone={data.activeAlertsCount > 0 ? 'danger' : 'neutral'}
          icon={<ShieldAlert className="h-4 w-4" />}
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
        <StatCard
          label={t.modules.dashboards.upcomingEvents}
          value={data.upcomingEventsCount}
          tone="success"
          icon={<CalendarDays className="h-4 w-4" />}
          action={
            <button
              type="button"
              onClick={() => onNavigate('/events')}
              className="text-xs font-medium text-[var(--accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              {t.modules.dashboards.viewAll}
            </button>
          }
        />
      </div>

      {data.pendingAcknowledgements.totalCount > 0 && (
        <section className="rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] p-5 text-[var(--warning-text)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">
              {t.modules.dashboards.pendingAcknowledgements} ({data.pendingAcknowledgements.totalCount})
            </h2>
            <div className="flex flex-wrap gap-2">
              {data.pendingAcknowledgements.alertsCount > 0 && (
                <Button variant="secondary" size="sm" onClick={() => onNavigate('/alerts')}>
                  {t.modules.dashboards.openAlerts} ({data.pendingAcknowledgements.alertsCount})
                </Button>
              )}
              {data.pendingAcknowledgements.noticesCount > 0 && (
                <Button variant="secondary" size="sm" onClick={() => onNavigate('/notices')}>
                  {t.modules.dashboards.openNotices} ({data.pendingAcknowledgements.noticesCount})
                </Button>
              )}
            </div>
          </div>
          <ul className="mt-3 space-y-2 text-xs">
            {data.pendingAcknowledgements.alerts.map((alert) => (
              <li key={`pa-alert-${alert.id}`} className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{localize(alert.title, alert.titleTe)}</span>
                <span className="opacity-80">{formatDateTime(alert.createdAt)}</span>
              </li>
            ))}
            {data.pendingAcknowledgements.notices.map((notice) => (
              <li key={`pa-notice-${notice.id}`} className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{localize(notice.title, notice.titleTe)}</span>
                <span className="opacity-80">{formatDateTime(notice.expiresAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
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
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/announcements?id=${item.id}`)}
                        className="text-left text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      >
                        {localize(item.title, item.titleTe)}
                      </button>
                      <p className="mt-1 line-clamp-2 text-xs text-[var(--text-secondary)]">
                        {localize(item.body, item.bodyTe)}
                      </p>
                      <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                        {item.category} · {formatDateTime(item.publishedAt)}
                      </p>
                    </div>
                    <Badge variant={item.isRead ? 'success' : 'accent'}>
                      {item.isRead
                        ? t.modules.announcements.readBadge
                        : t.modules.announcements.unreadBadge}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title={t.modules.dashboards.activeAlerts}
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
          {data.activeAlerts.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="h-5 w-5" />}
              title={t.status.active}
              description={t.modules.dashboards.noAlerts}
            />
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {data.activeAlerts.map((alert) => (
                <li key={alert.id} className="px-5 py-4 hover:bg-[var(--bg-surface-hover)]">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={SEVERITY_VARIANT[alert.severity]} className="uppercase">
                      {alert.severity}
                    </Badge>
                    <span className="text-xs text-[var(--text-muted)]">
                      {alert.targetDepartment ?? t.modules.alerts.campusWide}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-sm font-semibold text-[var(--text-primary)]">
                    {localize(alert.title, alert.titleTe)}
                  </h3>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {localize(alert.message, alert.messageTe)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title={t.modules.dashboards.activeNotices}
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
          {data.notices.length === 0 ? (
            <EmptyState
              icon={<BellRing className="h-5 w-5" />}
              title={t.status.empty}
              description={t.modules.dashboards.noNotices}
            />
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {data.notices.map((notice) => (
                <li key={notice.id} className="px-5 py-4 hover:bg-[var(--bg-surface-hover)]">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant={PRIORITY_VARIANT[notice.priority]} className="capitalize">
                      {notice.priority}
                    </Badge>
                    {notice.requiresAcknowledgement && (
                      <span
                        className={`text-[11px] font-medium ${
                          notice.isAcknowledged
                            ? 'text-[var(--success-text)]'
                            : 'text-[var(--warning-text)]'
                        }`}
                      >
                        {notice.isAcknowledged
                          ? t.modules.dashboards.acknowledged
                          : t.modules.dashboards.ackRequired}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-1.5 text-sm font-semibold text-[var(--text-primary)]">
                    {localize(notice.title, notice.titleTe)}
                  </h3>
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                    {notice.targetDepartment ?? t.modules.alerts.campusWide} ·{' '}
                    {formatDateTime(notice.expiresAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title={t.modules.dashboards.upcomingEventsSection}
            action={
              <button
                type="button"
                onClick={() => onNavigate('/events')}
                className="text-xs font-medium text-[var(--accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                {t.modules.dashboards.viewAll}
              </button>
            }
          />
          {data.upcomingEvents.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="h-5 w-5" />}
              title={t.status.empty}
              description={t.modules.dashboards.noEvents}
              action={
                <Button variant="secondary" size="sm" onClick={() => onNavigate('/events')}>
                  Browse Events
                </Button>
              }
            />
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {data.upcomingEvents.map((ev) => (
                <li key={ev.id} className="px-5 py-4 hover:bg-[var(--bg-surface-hover)]">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <button
                        type="button"
                        onClick={() => onNavigate('/events')}
                        className="text-left text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      >
                        {localize(ev.title, ev.titleTe)}
                      </button>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        {localize(ev.community.name, ev.community.nameTe)} · {ev.location}
                      </p>
                      <p className="mt-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                        {formatDateTime(ev.startsAt)} · {ev.registeredCount}
                        {ev.capacity !== null ? ` / ${ev.capacity}` : ''}
                      </p>
                    </div>
                    {ev.registrationStatus && (
                      <Badge variant="neutral" className="capitalize">
                        {t.status[ev.registrationStatus]}
                      </Badge>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader
          title={t.modules.dashboards.recentNotifications}
          action={
            <button
              type="button"
              onClick={() => onNavigate('/notifications')}
              className="text-xs font-medium text-[var(--accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              {t.modules.dashboards.viewAll}
            </button>
          }
        />
        {data.recentNotifications.length === 0 ? (
          <EmptyState
            icon={<Bell className="h-5 w-5" />}
            title={t.status.empty}
            description={t.modules.dashboards.noNotifications}
          />
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {data.recentNotifications.map((notif) => (
              <li
                key={notif.id}
                className="flex flex-col gap-2 px-5 py-3.5 hover:bg-[var(--bg-surface-hover)] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p
                    className={`text-sm ${
                      notif.readAt
                        ? 'font-medium text-[var(--text-secondary)]'
                        : 'font-semibold text-[var(--text-primary)]'
                    }`}
                  >
                    {localize(notif.title, notif.titleTe)}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                    {localize(notif.body, notif.bodyTe)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3 text-xs">
                  <span className="text-[var(--text-muted)] tabular-nums">
                    {formatDateTime(notif.createdAt)}
                  </span>
                  {notif.linkPath && (
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate(sanitizeInternalPath(notif.linkPath, '/notifications'))
                      }
                      className="font-medium text-[var(--accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      {t.modules.notifications.openLink}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
