import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ClipboardList,
  Eye,
  RefreshCw,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  ApiClientError,
  fetchAdminAuditLogById,
  fetchAdminAuditLogs,
} from '../../services/api.ts';
import type {
  AuditAction,
  PaginationMeta,
  PublicAuditLogEntry,
} from '../../types/api.ts';
import {
  AUDIT_ACTION_LABELS,
  AUDIT_ACTION_OPTIONS,
  ROLE_LABELS,
  formatDateTime,
} from '../../utils/format.ts';
import { Button } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { Modal } from '../ui/Modal.tsx';
import { Pagination } from '../ui/Pagination.tsx';

const DEFAULT_PAGINATION: PaginationMeta = {
  page: 1,
  pageSize: 25,
  total: 0,
  totalPages: 1,
};

function actionToneClass(action: AuditAction): string {
  if (
    action === 'user.login_failed' ||
    action === 'admin.user_deactivated' ||
    action === 'alert.broadcasted' ||
    action === 'notice.deleted' ||
    action === 'document.deleted' ||
    action === 'event.cancelled'
  ) {
    return 'text-[var(--danger-text)]';
  }
  if (
    action === 'admin.role_updated' ||
    action === 'admin.sessions_revoked' ||
    action === 'user.password_changed' ||
    action === 'announcement.updated' ||
    action === 'announcement.archived' ||
    action === 'notice.updated' ||
    action === 'notice.archived' ||
    action === 'event.updated' ||
    action === 'community.updated' ||
    action === 'team.closed'
  ) {
    return 'text-[var(--warning-text)]';
  }
  if (
    action === 'user.login_succeeded' ||
    action === 'user.registered' ||
    action === 'admin.user_reactivated' ||
    action === 'admin.bootstrap_completed' ||
    action === 'announcement.published' ||
    action === 'notice.published' ||
    action === 'alert.resolved' ||
    action === 'event.created' ||
    action === 'event.attendance_marked' ||
    action === 'community.created' ||
    action === 'team.created' ||
    action === 'document.uploaded'
  ) {
    return 'text-[var(--success-text)]';
  }
  return 'text-[var(--text-primary)]';
}

export function AuditLogsView() {
  const { token, clearLocalSession } = useAuth();

  // Draft & applied filter state
  const [actionFilter, setActionFilter] = useState<AuditAction | ''>('');
  const [actorIdDraft, setActorIdDraft] = useState('');
  const [targetIdDraft, setTargetIdDraft] = useState('');
  const [fromDraft, setFromDraft] = useState('');
  const [toDraft, setToDraft] = useState('');

  const [appliedFilters, setAppliedFilters] = useState<{
    action?: AuditAction;
    actorUserId?: number;
    targetUserId?: number;
    from?: string;
    to?: string;
  }>({});
  const [page, setPage] = useState(1);

  const [logs, setLogs] = useState<PublicAuditLogEntry[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>(DEFAULT_PAGINATION);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterError, setFilterError] = useState<string | null>(null);

  // Detail modal
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [selectedLog, setSelectedLog] = useState<PublicAuditLogEntry | null>(null);

  const loadLogs = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetchAdminAuditLogs(token, {
        ...appliedFilters,
        page,
        pageSize: 25,
      });
      setLogs(response.logs);
      setPagination(response.pagination);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearLocalSession();
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to load audit logs.');
    } finally {
      setLoading(false);
    }
  }, [token, appliedFilters, page, clearLocalSession]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const handleApplyFilters = (event: FormEvent) => {
    event.preventDefault();
    setFilterError(null);

    let actorUserId: number | undefined;
    if (actorIdDraft.trim()) {
      const parsed = Number(actorIdDraft.trim());
      if (!Number.isInteger(parsed) || parsed <= 0) {
        setFilterError('Actor ID must be a positive whole number.');
        return;
      }
      actorUserId = parsed;
    }

    let targetUserId: number | undefined;
    if (targetIdDraft.trim()) {
      const parsed = Number(targetIdDraft.trim());
      if (!Number.isInteger(parsed) || parsed <= 0) {
        setFilterError('Target ID must be a positive whole number.');
        return;
      }
      targetUserId = parsed;
    }

    if (fromDraft && toDraft && fromDraft > toDraft) {
      setFilterError('"From" date must be earlier than or equal to "To" date.');
      return;
    }

    setAppliedFilters({
      action: actionFilter || undefined,
      actorUserId,
      targetUserId,
      from: fromDraft || undefined,
      to: toDraft || undefined,
    });
    setPage(1);
  };

  const handleClearFilters = () => {
    setActionFilter('');
    setActorIdDraft('');
    setTargetIdDraft('');
    setFromDraft('');
    setToDraft('');
    setFilterError(null);
    setAppliedFilters({});
    setPage(1);
  };

  const hasFilters = Boolean(
    appliedFilters.action ||
      appliedFilters.actorUserId ||
      appliedFilters.targetUserId ||
      appliedFilters.from ||
      appliedFilters.to,
  );

  const openLogDetail = useCallback(
    async (logId: number) => {
      if (!token) return;
      setDetailOpen(true);
      setDetailLoading(true);
      setDetailError(null);
      setSelectedLog(null);
      try {
        const response = await fetchAdminAuditLogById(token, logId);
        setSelectedLog(response.log);
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 401) {
          clearLocalSession();
          return;
        }
        setDetailError(err instanceof Error ? err.message : 'Unable to load audit entry.');
      } finally {
        setDetailLoading(false);
      }
    },
    [token, clearLocalSession],
  );

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            Audit History
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
            Immutable, append-only record of authentication, profile, communication, and administrative events.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void loadLogs()}
          disabled={loading}
          leftIcon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}
        >
          Refresh
        </Button>
      </section>

      <section className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        {/* Filter form */}
        <form
          onSubmit={handleApplyFilters}
          className="space-y-3 border-b border-[var(--border-subtle)] px-6 py-4"
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label htmlFor="audit-action-filter" className="block text-xs font-medium text-[var(--text-secondary)]">
                Action
              </label>
              <select
                id="audit-action-filter"
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value as AuditAction | '')}
                className="mt-1 h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              >
                <option value="">All actions</option>
                {AUDIT_ACTION_OPTIONS.map((action) => (
                  <option key={action} value={action}>
                    {AUDIT_ACTION_LABELS[action] ?? action}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="audit-actor-id" className="block text-xs font-medium text-[var(--text-secondary)]">
                Actor User ID
              </label>
              <input
                id="audit-actor-id"
                type="number"
                min={1}
                placeholder="Any"
                value={actorIdDraft}
                onChange={(e) => setActorIdDraft(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 font-mono text-xs text-[var(--text-primary)] tabular-nums placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>

            <div>
              <label htmlFor="audit-target-id" className="block text-xs font-medium text-[var(--text-secondary)]">
                Target User ID
              </label>
              <input
                id="audit-target-id"
                type="number"
                min={1}
                placeholder="Any"
                value={targetIdDraft}
                onChange={(e) => setTargetIdDraft(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 font-mono text-xs text-[var(--text-primary)] tabular-nums placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>

            <div>
              <label htmlFor="audit-from-date" className="block text-xs font-medium text-[var(--text-secondary)]">
                From Date (UTC)
              </label>
              <input
                id="audit-from-date"
                type="date"
                value={fromDraft}
                onChange={(e) => setFromDraft(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>

            <div>
              <label htmlFor="audit-to-date" className="block text-xs font-medium text-[var(--text-secondary)]">
                To Date (UTC)
              </label>
              <input
                id="audit-to-date"
                type="date"
                value={toDraft}
                onChange={(e) => setToDraft(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {filterError ? (
              <p role="alert" className="text-xs text-[var(--danger-text)]">
                {filterError}
              </p>
            ) : (
              <p className="text-xs text-[var(--text-muted)]">
                Read-only view. Date filters apply UTC day boundaries (00:00–23:59 UTC); table
                timestamps render in your local timezone.
              </p>
            )}
            <div className="flex items-center gap-2">
              {hasFilters && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleClearFilters}
                  leftIcon={<X className="h-3.5 w-3.5" />}
                >
                  Clear
                </Button>
              )}
              <Button type="submit" size="sm">
                Apply Filters
              </Button>
            </div>
          </div>
        </form>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 border-b border-[var(--danger-border)] bg-[var(--danger-bg)] px-6 py-3 text-xs text-[var(--danger-text)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger-text)]" />
            <span>{error}</span>
          </div>
        )}

        {loading && logs.length === 0 ? (
          <div className="space-y-3 p-6" aria-busy="true">
            <div className="h-11 animate-pulse rounded-md bg-[var(--bg-surface-muted)]" />
            <div className="h-11 animate-pulse rounded-md bg-[var(--bg-surface-muted)]" />
            <div className="h-11 animate-pulse rounded-md bg-[var(--bg-surface-muted)]" />
          </div>
        ) : logs.length === 0 ? (
          <EmptyState
            icon={<ClipboardList className="h-5 w-5" />}
            title={hasFilters ? 'No matching audit events' : 'No audit events recorded yet'}
            description={
              hasFilters
                ? 'Try expanding the date range or clearing filters.'
                : 'Authentication, profile updates, and administrative actions will appear here as they happen.'
            }
            action={
              hasFilters ? (
                <Button variant="secondary" size="sm" onClick={handleClearFilters}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-xs font-medium text-[var(--text-muted)]">
                  <th className="px-6 py-3">Timestamp</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Target</th>
                  <th className="px-4 py-3">Resource</th>
                  <th className="px-6 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {logs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[var(--bg-surface-hover)]">
                    <td
                      className="px-6 py-3 font-mono text-xs text-[var(--text-secondary)] tabular-nums whitespace-nowrap"
                      title={`UTC: ${entry.createdAt}`}
                    >
                      {formatDateTime(entry.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p className={`font-medium ${actionToneClass(entry.action)}`}>
                        {AUDIT_ACTION_LABELS[entry.action] ?? entry.action}
                      </p>
                      <p className="font-mono text-[11px] text-[var(--text-muted)]">{entry.action}</p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {entry.actor ? (
                        <div>
                          <p className="font-medium text-[var(--text-primary)]">{entry.actor.fullName}</p>
                          <p className="text-[var(--text-muted)]">
                            {ROLE_LABELS[entry.actor.role]} ·{' '}
                            <span className="font-mono tabular-nums">#{entry.actor.id}</span>
                          </p>
                        </div>
                      ) : entry.actorUserId ? (
                        <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                          User #{entry.actorUserId}
                        </span>
                      ) : (
                        <span className="text-[var(--text-muted)]">System / Anonymous</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {entry.target ? (
                        <div>
                          <p className="font-medium text-[var(--text-primary)]">{entry.target.fullName}</p>
                          <p className="text-[var(--text-muted)]">
                            {ROLE_LABELS[entry.target.role]} ·{' '}
                            <span className="font-mono tabular-nums">#{entry.target.id}</span>
                          </p>
                        </div>
                      ) : entry.targetUserId ? (
                        <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                          User #{entry.targetUserId}
                        </span>
                      ) : (
                        <span className="text-[var(--text-muted)]">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[var(--text-secondary)]">
                      {entry.resourceType}
                      {entry.resourceId ? ` #${entry.resourceId}` : ''}
                    </td>
                    <td className="px-6 py-3 text-right">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void openLogDetail(entry.id)}
                        leftIcon={<Eye className="h-3.5 w-3.5" />}
                      >
                        Inspect
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <Pagination
          pagination={pagination}
          onPageChange={setPage}
          disabled={loading}
          itemLabel="events"
        />
      </section>

      {/* Detail modal */}
      <Modal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title={
          selectedLog ? (AUDIT_ACTION_LABELS[selectedLog.action] ?? selectedLog.action) : 'Audit Event Details'
        }
        description={
          selectedLog
            ? `Event #${selectedLog.id} · ${formatDateTime(selectedLog.createdAt)} (UTC: ${selectedLog.createdAt})`
            : 'Loading immutable audit entry.'
        }
        size="lg"
        footer={
          <Button variant="secondary" size="sm" onClick={() => setDetailOpen(false)}>
            Close
          </Button>
        }
      >
        {detailLoading ? (
          <div className="space-y-3 py-4" aria-busy="true">
            <div className="h-5 w-48 animate-pulse rounded bg-[var(--bg-surface-muted)]" />
            <div className="h-32 animate-pulse rounded-lg bg-[var(--bg-surface-muted)]" />
          </div>
        ) : detailError ? (
          <div role="alert" className="flex items-start gap-2.5 text-sm text-[var(--danger-text)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{detailError}</span>
          </div>
        ) : selectedLog ? (
          <div className="space-y-5 text-xs">
            <dl className="grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-[var(--text-muted)]">Action key</dt>
                <dd className="mt-1 font-mono font-medium text-[var(--text-primary)]">
                  {selectedLog.action}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Resource</dt>
                <dd className="mt-1 font-mono text-[var(--text-primary)]">
                  {selectedLog.resourceType}
                  {selectedLog.resourceId ? ` #${selectedLog.resourceId}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Actor</dt>
                <dd className="mt-1 text-[var(--text-primary)]">
                  {selectedLog.actor
                    ? `${selectedLog.actor.fullName} (${ROLE_LABELS[selectedLog.actor.role]} · #${selectedLog.actor.id})`
                    : selectedLog.actorUserId
                      ? `User #${selectedLog.actorUserId}`
                      : 'System / Anonymous'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Target</dt>
                <dd className="mt-1 text-[var(--text-primary)]">
                  {selectedLog.target
                    ? `${selectedLog.target.fullName} (${ROLE_LABELS[selectedLog.target.role]} · #${selectedLog.target.id})`
                    : selectedLog.targetUserId
                      ? `User #${selectedLog.targetUserId}`
                      : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">IP Address</dt>
                <dd className="mt-1 font-mono text-[var(--text-secondary)]">
                  {selectedLog.ipAddress ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Request ID</dt>
                <dd className="mt-1 truncate font-mono text-[var(--text-secondary)]">
                  {selectedLog.requestId ?? '—'}
                </dd>
              </div>
            </dl>

            <div className="border-t border-[var(--border-subtle)] pt-4">
              <h3 className="font-medium text-[var(--text-muted)]">Sanitized Metadata</h3>
              <pre className="mt-2 max-h-64 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-4 font-mono text-xs leading-relaxed text-[var(--text-primary)]">
                {JSON.stringify(selectedLog.metadata ?? {}, null, 2)}
              </pre>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
