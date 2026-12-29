import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Archive,
  BellRing,
  CheckCircle2,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useI18n } from '../../i18n/I18nContext.tsx';
import {
  acknowledgeSmartNotice,
  archiveSmartNotice,
  createSmartNotice,
  deleteSmartNotice,
  fetchNotices,
  updateSmartNotice,
} from '../../services/api.ts';
import type {
  NoticePriority,
  PaginationMeta,
  SmartNoticeItem,
  UserRole,
} from '../../types/api.ts';
import { formatDateTime } from '../../utils/format.ts';
import { Button } from '../ui/Button.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { Modal } from '../ui/Modal.tsx';
import { Pagination } from '../ui/Pagination.tsx';
import { useToast } from '../ui/ToastProvider.tsx';

interface NoticesViewProps {
  onMutated?: () => Promise<void>;
}

const PRIORITY_STYLE: Record<NoticePriority, string> = {
  urgent: 'text-[var(--danger-text)] bg-[var(--danger-bg)] ring-[var(--danger-border)]',
  high: 'text-[var(--warning-text)] bg-[var(--warning-bg)] ring-[var(--warning-border)]',
  normal: 'text-[var(--accent-text)] bg-[var(--accent-soft)] ring-[var(--info-border)]',
  low: 'text-[var(--text-secondary)] bg-[var(--bg-surface-muted)] ring-[var(--border-subtle)]',
};

function toDateTimeLocalValue(iso?: string): string {
  const date = iso ? new Date(iso) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function NoticesView({ onMutated }: NoticesViewProps) {
  const { token, user } = useAuth();
  const { t, localize } = useI18n();
  const { showToast } = useToast();

  const isAdmin = user?.role === 'admin';
  const isFaculty = user?.role === 'faculty';
  const canPublish = isAdmin || isFaculty;
  const facultyMissingDept = isFaculty && !user?.department?.trim();

  const [statusTab, setStatusTab] = useState<'active' | 'expired' | 'archived' | 'all'>('active');
  const [priorityFilter, setPriorityFilter] = useState<NoticePriority | ''>('');
  const [searchDraft, setSearchDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const [notices, setNotices] = useState<SmartNoticeItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 20,
    total: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Detail modal
  const [selectedNotice, setSelectedNotice] = useState<SmartNoticeItem | null>(null);
  const [acking, setAcking] = useState(false);

  // Create / Edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingNotice, setEditingNotice] = useState<SmartNoticeItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [titleTe, setTitleTe] = useState('');
  const [body, setBody] = useState('');
  const [bodyTe, setBodyTe] = useState('');
  const [priority, setPriority] = useState<NoticePriority>('normal');
  const [targetDepartment, setTargetDepartment] = useState('');
  const [targetGraduationYear, setTargetGraduationYear] = useState('');
  const [targetRole, setTargetRole] = useState<UserRole | ''>('');
  const [isPinned, setIsPinned] = useState(false);
  const [requiresAck, setRequiresAck] = useState(false);
  const [expiresAtLocal, setExpiresAtLocal] = useState(toDateTimeLocalValue());

  // Confirm dialogs
  const [archiveTarget, setArchiveTarget] = useState<SmartNoticeItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SmartNoticeItem | null>(null);
  const [mutating, setMutating] = useState(false);

  const priorityLabel = (value: NoticePriority) => {
    switch (value) {
      case 'urgent':
        return t.modules.notices.priorityUrgent;
      case 'high':
        return t.modules.notices.priorityHigh;
      case 'normal':
        return t.modules.notices.priorityNormal;
      case 'low':
        return t.modules.notices.priorityLow;
    }
  };

  const loadNotices = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchNotices(token, {
        status: statusTab,
        priority: priorityFilter || undefined,
        search: searchQuery || undefined,
        page,
        pageSize: 20,
      });
      setNotices(data.notices);
      setPagination(data.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.status.error);
      setNotices([]);
    } finally {
      setLoading(false);
    }
  }, [token, statusTab, priorityFilter, searchQuery, page, t.status.error]);

  useEffect(() => {
    void loadNotices();
  }, [loadNotices]);

  const openCreateModal = () => {
    setEditingNotice(null);
    setTitle('');
    setTitleTe('');
    setBody('');
    setBodyTe('');
    setPriority('normal');
    setTargetDepartment(isFaculty ? (user?.department ?? '') : '');
    setTargetGraduationYear('');
    setTargetRole('');
    setIsPinned(false);
    setRequiresAck(false);
    setExpiresAtLocal(toDateTimeLocalValue());
    setFormOpen(true);
  };

  const openEditModal = (notice: SmartNoticeItem) => {
    setEditingNotice(notice);
    setTitle(notice.title);
    setTitleTe(notice.titleTe ?? '');
    setBody(notice.body);
    setBodyTe(notice.bodyTe ?? '');
    setPriority(notice.priority);
    setTargetDepartment(notice.targetDepartment ?? (isFaculty ? (user?.department ?? '') : ''));
    setTargetGraduationYear(notice.targetGraduationYear ? String(notice.targetGraduationYear) : '');
    setTargetRole(notice.targetRole ?? '');
    setIsPinned(notice.isPinned);
    setRequiresAck(notice.requiresAcknowledgement);
    setExpiresAtLocal(toDateTimeLocalValue(notice.expiresAt));
    setFormOpen(true);
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!token) return;
    setSaving(true);
    try {
      const expiresDate = new Date(expiresAtLocal);
      const parsedYear = targetGraduationYear.trim() ? Number(targetGraduationYear.trim()) : null;
      const payload = {
        title,
        titleTe: titleTe.trim() || null,
        body,
        bodyTe: bodyTe.trim() || null,
        priority,
        targetDepartment: isFaculty ? user?.department ?? null : targetDepartment.trim() || null,
        targetGraduationYear: parsedYear && Number.isInteger(parsedYear) ? parsedYear : null,
        targetRole: targetRole || null,
        isPinned,
        requiresAcknowledgement: requiresAck,
        expiresAt: expiresDate.toISOString(),
      };

      if (editingNotice) {
        await updateSmartNotice(token, editingNotice.id, payload);
        showToast(t.modules.notices.updateSuccess, 'success');
      } else {
        await createSmartNotice(token, payload);
        showToast(t.modules.notices.publishSuccess, 'success');
      }
      setFormOpen(false);
      await loadNotices();
      await onMutated?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAcknowledge = async (notice: SmartNoticeItem) => {
    if (!token) return;
    setAcking(true);
    try {
      const result = await acknowledgeSmartNotice(token, notice.id);
      showToast(t.modules.notices.ackSuccess, 'success');
      setSelectedNotice((prev) =>
        prev && prev.id === notice.id
          ? { ...prev, isAcknowledged: true, acknowledgedAt: result.acknowledgedAt }
          : prev,
      );
      await loadNotices();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setAcking(false);
    }
  };

  const handleArchiveConfirm = async () => {
    if (!token || !archiveTarget) return;
    setMutating(true);
    try {
      await archiveSmartNotice(token, archiveTarget.id);
      showToast(t.modules.notices.archiveSuccess, 'success');
      setArchiveTarget(null);
      setSelectedNotice(null);
      await loadNotices();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setMutating(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!token || !deleteTarget) return;
    setMutating(true);
    try {
      await deleteSmartNotice(token, deleteTarget.id);
      showToast(t.modules.notices.deleteSuccess, 'success');
      setDeleteTarget(null);
      setSelectedNotice(null);
      await loadNotices();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setMutating(false);
    }
  };

  const isExpiringSoon = (notice: SmartNoticeItem) => {
    if (notice.archivedAt || notice.isExpired) return false;
    const msLeft = new Date(notice.expiresAt).getTime() - Date.now();
    return msLeft > 0 && msLeft < 48 * 60 * 60 * 1000;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            {t.modules.notices.title}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{t.modules.notices.subtitle}</p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => void loadNotices()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t.actions.refresh}
          </Button>
          {canPublish && (
            <Button
              variant="primary"
              size="sm"
              onClick={openCreateModal}
              disabled={facultyMissingDept}
            >
              <Plus className="h-4 w-4" />
              {t.modules.notices.createTitle}
            </Button>
          )}
        </div>
      </div>

      {facultyMissingDept && (
        <div className="rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 py-3 text-sm text-[var(--warning-text)]">
          {t.modules.notices.departmentRequiredWarning}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex flex-wrap rounded-lg bg-[var(--bg-surface-muted)] p-1" role="tablist">
          {(['active', 'expired', 'archived', 'all'] as const).map((tab) => {
            const label =
              tab === 'active'
                ? t.status.active
                : tab === 'expired'
                  ? t.status.expired
                  : tab === 'archived'
                    ? t.status.archived
                    : t.status.all;
            const active = statusTab === tab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setStatusTab(tab);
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

        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setSearchQuery(searchDraft.trim());
              setPage(1);
            }}
            className="relative"
          >
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
            <input
              type="search"
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              placeholder={t.modules.notices.searchPlaceholder}
              className="h-9 rounded-lg border border-[var(--border-subtle)] pl-8 pr-3 text-xs focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
            />
          </form>

          <select
            value={priorityFilter}
            onChange={(e) => {
              setPriorityFilter(e.target.value as NoticePriority | '');
              setPage(1);
            }}
            aria-label={t.modules.notices.priorityLabel}
            className="h-9 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
          >
            <option value="">{t.status.all}</option>
            <option value="urgent">{t.modules.notices.priorityUrgent}</option>
            <option value="high">{t.modules.notices.priorityHigh}</option>
            <option value="normal">{t.modules.notices.priorityNormal}</option>
            <option value="low">{t.modules.notices.priorityLow}</option>
          </select>
        </div>
      </div>

      {/* Notices list */}
      {loading ? (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center text-sm text-[var(--text-muted)]">
          {t.status.loading}
        </div>
      ) : error ? (
        <div className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-6 text-sm text-[var(--danger-text)]">
          {error}
        </div>
      ) : notices.length === 0 ? (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <EmptyState
            icon={<BellRing className="h-5 w-5" />}
            title={t.modules.notices.empty}
            description={t.modules.notices.subtitle}
          />
        </div>
      ) : (
        <div className="space-y-3">
          {notices.map((notice) => (
            <article
              key={notice.id}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 transition-colors hover:border-[var(--border-strong)]"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {notice.isPinned && (
                      <span className="inline-flex items-center gap-1 font-semibold text-[var(--accent-text)]">
                        <Pin className="h-3 w-3" aria-hidden="true" />
                        {t.modules.notices.pinnedLabel}
                      </span>
                    )}
                    <span
                      className={`inline-flex rounded-md px-2 py-0.5 font-semibold ring-1 ring-inset ${PRIORITY_STYLE[notice.priority]}`}
                    >
                      {priorityLabel(notice.priority)}
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      {notice.targetDepartment ?? t.modules.alerts.campusWide}
                    </span>
                    {notice.targetGraduationYear && (
                      <span className="text-[var(--text-muted)] tabular-nums">
                        · {notice.targetGraduationYear}
                      </span>
                    )}
                    {notice.targetRole && (
                      <span className="text-[var(--text-muted)]">· {t.roles[notice.targetRole]}</span>
                    )}
                    {isExpiringSoon(notice) && (
                      <span className="font-medium text-[var(--warning-text)]">· {t.status.expiringSoon}</span>
                    )}
                    {notice.isExpired && !notice.archivedAt && (
                      <span className="font-medium text-[var(--danger-text)]">· {t.status.expired}</span>
                    )}
                    {notice.archivedAt && (
                      <span className="font-medium text-[var(--text-muted)]">· {t.status.archived}</span>
                    )}
                    {notice.requiresAcknowledgement && (
                      <span className="font-medium text-[var(--accent-text)]">
                        · {t.modules.notices.ackRequiredBadge}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedNotice(notice)}
                    className="block text-left text-base font-semibold text-[var(--text-primary)] hover:text-[var(--accent-text)]"
                  >
                    {localize(notice.title, notice.titleTe)}
                  </button>
                  <p className="line-clamp-2 text-sm text-[var(--text-secondary)]">
                    {localize(notice.body, notice.bodyTe)}
                  </p>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-[var(--text-muted)]">
                    <span>
                      {t.modules.notices.expiresAtLabel}: {formatDateTime(notice.expiresAt)}
                    </span>
                    {notice.author && <span>{notice.author.fullName}</span>}
                    {notice.canManage && notice.acknowledgementCount !== null && (
                      <span className="tabular-nums">
                        {notice.acknowledgementCount} {t.modules.notices.acknowledgementsCount}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                  {notice.isAcknowledged && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--success-bg)] px-2.5 py-1 text-xs font-medium text-[var(--success-text)]">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      {t.status.acknowledged}
                    </span>
                  )}
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setSelectedNotice(notice)}
                    >
                      {t.actions.viewDetails}
                    </Button>
                    {notice.canManage && !notice.archivedAt && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t.actions.edit}
                        onClick={() => openEditModal(notice)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </article>
          ))}

          {pagination.totalPages > 1 && (
            <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <Pagination
                pagination={pagination}
                onPageChange={(next) => setPage(next)}
                disabled={loading}
              />
            </div>
          )}
        </div>
      )}

      {/* Detail Modal */}
      <Modal
        open={selectedNotice !== null}
        onClose={() => setSelectedNotice(null)}
        title={selectedNotice ? localize(selectedNotice.title, selectedNotice.titleTe) : ''}
        size="lg"
      >
        {selectedNotice && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
              <span
                className={`rounded-md px-2 py-0.5 font-semibold ring-1 ring-inset ${PRIORITY_STYLE[selectedNotice.priority]}`}
              >
                {priorityLabel(selectedNotice.priority)}
              </span>
              <span>{selectedNotice.targetDepartment ?? t.modules.alerts.campusWide}</span>
              {selectedNotice.targetGraduationYear && (
                <span>· {selectedNotice.targetGraduationYear}</span>
              )}
              {selectedNotice.targetRole && <span>· {t.roles[selectedNotice.targetRole]}</span>}
              <span>· {formatDateTime(selectedNotice.expiresAt)}</span>
            </div>

            <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--text-primary)]">
              {localize(selectedNotice.body, selectedNotice.bodyTe)}
            </p>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
              <div className="text-xs text-[var(--text-muted)]">
                {selectedNotice.author && <span>{selectedNotice.author.fullName}</span>}
                {selectedNotice.canManage && selectedNotice.acknowledgementCount !== null && (
                  <span className="ml-3 tabular-nums">
                    {selectedNotice.acknowledgementCount} {t.modules.notices.acknowledgementsCount}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedNotice.requiresAcknowledgement &&
                  !selectedNotice.archivedAt &&
                  !selectedNotice.isExpired &&
                  (selectedNotice.isAcknowledged ? (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--success-bg)] px-3 py-1.5 text-xs font-medium text-[var(--success-text)]">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      {t.status.acknowledged}
                    </span>
                  ) : (
                    <Button
                      variant="primary"
                      size="sm"
                      loading={acking}
                      onClick={() => void handleAcknowledge(selectedNotice)}
                    >
                      {t.modules.notices.acknowledgeNotice}
                    </Button>
                  ))}

                {selectedNotice.canManage && !selectedNotice.archivedAt && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const n = selectedNotice;
                      setSelectedNotice(null);
                      openEditModal(n);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    {t.actions.edit}
                  </Button>
                )}

                {selectedNotice.canManage && !selectedNotice.archivedAt && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setArchiveTarget(selectedNotice)}
                  >
                    <Archive className="h-3.5 w-3.5" />
                    {t.actions.archive}
                  </Button>
                )}

                {selectedNotice.canManage && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => setDeleteTarget(selectedNotice)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t.actions.delete}
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Create / Edit Modal */}
      <Modal
        open={formOpen}
        onClose={() => !saving && setFormOpen(false)}
        title={editingNotice ? t.modules.notices.editTitle : t.modules.notices.createTitle}
        size="lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.alerts.titleLabel} *
              </label>
              <input
                required
                minLength={3}
                maxLength={160}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="h-10 w-full rounded-lg border border-[var(--border-strong)] px-3 text-sm focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.alerts.titleTeLabel}
              </label>
              <input
                maxLength={220}
                value={titleTe}
                onChange={(e) => setTitleTe(e.target.value)}
                className="h-10 w-full rounded-lg border border-[var(--border-strong)] px-3 text-sm focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.notices.bodyLabel} *
              </label>
              <textarea
                required
                minLength={5}
                maxLength={5000}
                rows={4}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-sm focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.notices.bodyTeLabel}
              </label>
              <textarea
                maxLength={6000}
                rows={4}
                value={bodyTe}
                onChange={(e) => setBodyTe(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-sm focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.notices.priorityLabel}
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as NoticePriority)}
                className="h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              >
                <option value="low">{t.modules.notices.priorityLow}</option>
                <option value="normal">{t.modules.notices.priorityNormal}</option>
                <option value="high">{t.modules.notices.priorityHigh}</option>
                <option value="urgent">{t.modules.notices.priorityUrgent}</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.alerts.departmentLabel}
              </label>
              <input
                value={targetDepartment}
                onChange={(e) => setTargetDepartment(e.target.value)}
                disabled={isFaculty}
                placeholder={isAdmin ? t.modules.alerts.campusWide : undefined}
                className="h-10 w-full rounded-lg border border-[var(--border-strong)] px-3 text-sm disabled:bg-[var(--bg-surface-muted)] disabled:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.alerts.graduationYearLabel}
              </label>
              <input
                type="number"
                min={1950}
                max={2100}
                value={targetGraduationYear}
                onChange={(e) => setTargetGraduationYear(e.target.value)}
                placeholder={t.modules.alerts.allYears}
                className="h-10 w-full rounded-lg border border-[var(--border-strong)] px-3 text-sm focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.alerts.roleLabel}
              </label>
              <select
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value as UserRole | '')}
                className="h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              >
                <option value="">{t.modules.alerts.allRoles}</option>
                <option value="student">{t.roles.student}</option>
                <option value="organizer">{t.roles.organizer}</option>
                <option value="faculty">{t.roles.faculty}</option>
                <option value="admin">{t.roles.admin}</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.notices.expiresAtLabel} *
              </label>
              <input
                required
                type="datetime-local"
                value={expiresAtLocal}
                onChange={(e) => setExpiresAtLocal(e.target.value)}
                className="h-10 w-full rounded-lg border border-[var(--border-strong)] px-3 text-sm focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>

            <div className="flex flex-col justify-center gap-2 pt-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={isPinned}
                  onChange={(e) => setIsPinned(e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--border-strong)] text-[var(--accent-text)] focus:ring-indigo-600"
                />
                {t.modules.notices.pinNotice}
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={requiresAck}
                  onChange={(e) => setRequiresAck(e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--border-strong)] text-[var(--accent-text)] focus:ring-indigo-600"
                />
                {t.modules.notices.requiresAckLabel}
              </label>
            </div>
          </div>

          {isFaculty && (
            <p className="text-xs text-[var(--text-muted)]">{t.modules.notices.departmentLockedHint}</p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setFormOpen(false)}
              disabled={saving}
            >
              {t.actions.cancel}
            </Button>
            <Button type="submit" variant="primary" size="sm" loading={saving}>
              {editingNotice ? t.actions.save : t.actions.publish}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={archiveTarget !== null}
        onClose={() => setArchiveTarget(null)}
        onConfirm={() => void handleArchiveConfirm()}
        title={t.modules.notices.archiveConfirmTitle}
        description={t.modules.notices.archiveConfirmBody}
        confirmLabel={t.actions.archive}
        cancelLabel={t.actions.cancel}
        loading={mutating}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDeleteConfirm()}
        title={t.modules.notices.deleteConfirmTitle}
        description={t.modules.notices.deleteConfirmBody}
        confirmLabel={t.actions.delete}
        cancelLabel={t.actions.cancel}
        tone="danger"
        loading={mutating}
      />
    </div>
  );
}
