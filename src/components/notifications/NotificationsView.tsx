import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Bell,
  Check,
  CheckCheck,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { sanitizeInternalPath } from '../../hooks/useRouter.ts';
import { useI18n } from '../../i18n/I18nContext.tsx';
import {
  fetchNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
  setNotificationArchiveState,
} from '../../services/api.ts';
import type {
  NotificationType,
  PaginationMeta,
  UserNotificationItem,
} from '../../types/api.ts';
import { formatDateTime } from '../../utils/format.ts';
import { Button } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { Pagination } from '../ui/Pagination.tsx';
import { useToast } from '../ui/ToastProvider.tsx';

interface NotificationsViewProps {
  onNavigate: (to: string) => void;
  onUnreadCountChanged?: () => Promise<void>;
}

export function NotificationsView({
  onNavigate,
  onUnreadCountChanged,
}: NotificationsViewProps) {
  const { token } = useAuth();
  const { t, localize } = useI18n();
  const { showToast } = useToast();

  const [tab, setTab] = useState<'all' | 'unread' | 'archived'>('all');
  const [typeFilter, setTypeFilter] = useState<NotificationType | ''>('');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<UserNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 20,
    total: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const typeLabel = (type: NotificationType) => {
    switch (type) {
      case 'emergency_alert':
        return t.modules.notifications.typeAlert;
      case 'notice':
        return t.modules.notifications.typeNotice;
      case 'announcement':
        return t.modules.notifications.typeAnnouncement;
      case 'event':
        return t.modules.notifications.typeEvent;
      case 'team':
        return t.modules.notifications.typeTeam;
      case 'document':
        return t.modules.notifications.typeDocument;
      case 'system':
        return t.modules.notifications.typeSystem;
    }
  };

  const loadNotifications = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchNotifications(token, {
        status: tab === 'archived' ? 'archived' : 'active',
        unreadOnly: tab === 'unread',
        type: typeFilter || undefined,
        page,
        pageSize: 20,
      });
      setItems(data.notifications);
      setUnreadCount(data.unreadCount);
      setPagination(data.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.status.error);
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [token, tab, typeFilter, page, t.status.error]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  const handleMarkRead = async (item: UserNotificationItem) => {
    if (!token || item.readAt) return;
    setBusyId(item.id);
    try {
      const res = await markNotificationAsRead(token, item.id);
      setUnreadCount(res.unreadCount);
      await loadNotifications();
      await onUnreadCountChanged?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (!token || unreadCount === 0) return;
    setMarkingAll(true);
    try {
      await markAllNotificationsAsRead(token);
      showToast(t.modules.notifications.markAllSuccess, 'success');
      setUnreadCount(0);
      await loadNotifications();
      await onUnreadCountChanged?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setMarkingAll(false);
    }
  };

  const handleArchiveToggle = async (item: UserNotificationItem) => {
    if (!token) return;
    setBusyId(item.id);
    try {
      const nextArchived = !item.archivedAt;
      const res = await setNotificationArchiveState(token, item.id, nextArchived);
      setUnreadCount(res.unreadCount);
      await loadNotifications();
      await onUnreadCountChanged?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenLink = async (item: UserNotificationItem) => {
    if (!item.linkPath) return;
    const safePath = sanitizeInternalPath(item.linkPath, '/notifications');
    if (token && !item.readAt) {
      try {
        await markNotificationAsRead(token, item.id);
        await onUnreadCountChanged?.();
      } catch {
        // Navigate regardless of read-mark transient error.
      }
    }
    onNavigate(safePath);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            {t.modules.notifications.title}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{t.modules.notifications.subtitle}</p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            <span className="font-semibold text-[var(--accent-text)] tabular-nums">{unreadCount}</span>{' '}
            {t.modules.notifications.unreadSummary} · {t.modules.notifications.pollingNotice}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadNotifications()}
            disabled={loading}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t.actions.refresh}
          </Button>
          {unreadCount > 0 && (
            <Button
              variant="primary"
              size="sm"
              loading={markingAll}
              onClick={() => void handleMarkAllRead()}
            >
              <CheckCheck className="h-3.5 w-3.5" />
              {t.actions.markAllRead}
            </Button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-lg bg-[var(--bg-surface-muted)] p-1" role="tablist">
          {(['all', 'unread', 'archived'] as const).map((nextTab) => {
            const label =
              nextTab === 'all'
                ? t.status.all
                : nextTab === 'unread'
                  ? t.status.unread
                  : t.status.archived;
            const active = tab === nextTab;
            return (
              <button
                key={nextTab}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setTab(nextTab);
                  setPage(1);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  active ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <select
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value as NotificationType | '');
            setPage(1);
          }}
          className="h-9 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
        >
          <option value="">{t.status.all}</option>
          <option value="emergency_alert">{t.modules.notifications.typeAlert}</option>
          <option value="notice">{t.modules.notifications.typeNotice}</option>
          <option value="announcement">{t.modules.notifications.typeAnnouncement}</option>
          <option value="event">{t.modules.notifications.typeEvent}</option>
          <option value="team">{t.modules.notifications.typeTeam}</option>
          <option value="document">{t.modules.notifications.typeDocument}</option>
          <option value="system">{t.modules.notifications.typeSystem}</option>
        </select>
      </div>

      {/* Inbox */}
      {loading ? (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center text-sm text-[var(--text-muted)]">
          {t.status.loading}
        </div>
      ) : error ? (
        <div className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-6 text-sm text-[var(--danger-text)]">
          {error}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <EmptyState
            icon={<Bell className="h-5 w-5" />}
            title={t.modules.notifications.empty}
            description={t.modules.notifications.subtitle}
          />
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] divide-y divide-[var(--border-subtle)]">
          {items.map((item) => {
            const isUnread = !item.readAt;
            return (
              <div
                key={item.id}
                className={`flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between ${
                  isUnread ? 'bg-[var(--accent-soft)]/40' : 'bg-[var(--bg-surface)]'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        item.type === 'emergency_alert'
                          ? 'text-[var(--danger-text)]'
                          : item.type === 'notice'
                            ? 'text-[var(--accent-text)]'
                            : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {typeLabel(item.type)}
                    </span>
                    <span className="text-[var(--text-muted)]">·</span>
                    <span className="text-[var(--text-muted)] tabular-nums">
                      {formatDateTime(item.createdAt)}
                    </span>
                    {isUnread && (
                      <span className="font-medium text-[var(--accent-text)]">· {t.status.unread}</span>
                    )}
                  </div>

                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    {localize(item.title, item.titleTe)}
                  </p>
                  <p className="text-sm text-[var(--text-secondary)]">{localize(item.body, item.bodyTe)}</p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {item.linkPath && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleOpenLink(item)}
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      {t.modules.notifications.openLink}
                    </Button>
                  )}
                  {isUnread && !item.archivedAt && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busyId === item.id}
                      onClick={() => void handleMarkRead(item)}
                    >
                      <Check className="h-3.5 w-3.5" />
                      {t.actions.markRead}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busyId === item.id}
                    onClick={() => void handleArchiveToggle(item)}
                  >
                    {item.archivedAt ? (
                      <>
                        <ArchiveRestore className="h-3.5 w-3.5" />
                        {t.modules.notifications.unarchive}
                      </>
                    ) : (
                      <>
                        <Archive className="h-3.5 w-3.5" />
                        {t.actions.archive}
                      </>
                    )}
                  </Button>
                </div>
              </div>
            );
          })}

          {pagination.totalPages > 1 && (
            <Pagination
              pagination={pagination}
              onPageChange={(next) => setPage(next)}
              disabled={loading}
            />
          )}
        </div>
      )}
    </div>
  );
}
