import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Archive,
  CheckCircle2,
  Clock,
  Eye,
  Megaphone,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useI18n } from '../../i18n/I18nContext.tsx';
import {
  ApiClientError,
  archiveAnnouncement,
  createAnnouncement,
  fetchAnnouncementById,
  fetchAnnouncements,
  markAnnouncementAsRead,
  updateAnnouncement,
} from '../../services/api.ts';
import type { AnnouncementItem, PaginationMeta } from '../../types/api.ts';
import { formatDateTime } from '../../utils/format.ts';
import { Button } from '../ui/Button.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { Modal } from '../ui/Modal.tsx';
import { Pagination } from '../ui/Pagination.tsx';
import { useToast } from '../ui/ToastProvider.tsx';

interface AnnouncementsViewProps {
  initialAnnouncementId?: number | null;
}

interface AnnouncementFormState {
  title: string;
  titleTe: string;
  body: string;
  bodyTe: string;
  category: string;
  targetDepartment: string;
  targetGraduationYear: string;
  isPinned: boolean;
  publishedAt: string;
}

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function emptyFormState(defaultDepartment: string): AnnouncementFormState {
  return {
    title: '',
    titleTe: '',
    body: '',
    bodyTe: '',
    category: 'general',
    targetDepartment: defaultDepartment,
    targetGraduationYear: '',
    isPinned: false,
    publishedAt: '',
  };
}

export function AnnouncementsView({ initialAnnouncementId = null }: AnnouncementsViewProps) {
  const { token, user } = useAuth();
  const { t, localize } = useI18n();
  const { showToast } = useToast();

  const isAdmin = user?.role === 'admin';
  const isFaculty = user?.role === 'faculty';
  const canCreate = isAdmin || isFaculty;
  const facultyDepartment = isFaculty ? (user?.department?.trim() || '') : '';
  const facultyMissingDept = isFaculty && !facultyDepartment;

  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 10,
    total: 0,
    totalPages: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<AnnouncementItem | null>(null);
  const [form, setForm] = useState<AnnouncementFormState>(() => emptyFormState(facultyDepartment));
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [archiveTarget, setArchiveTarget] = useState<AnnouncementItem | null>(null);
  const [isArchiving, setIsArchiving] = useState(false);
  const [markingId, setMarkingId] = useState<number | null>(null);

  const [detailItem, setDetailItem] = useState<AnnouncementItem | null>(null);

  const loadAnnouncements = useCallback(async () => {
    if (!token) return;
    setIsLoading(true);
    setError(null);
    setErrorCode(undefined);
    try {
      const data = await fetchAnnouncements(token, {
        status: statusFilter,
        category: categoryFilter.trim() || undefined,
        pinnedOnly: pinnedOnly || undefined,
        unreadOnly: unreadOnly || undefined,
        search: appliedSearch || undefined,
        page,
        pageSize: 10,
      });
      setItems(data.announcements);
      setPagination(data.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.status.error);
      setErrorCode(err instanceof ApiClientError ? err.code : undefined);
      setItems([]);
    } finally {
      setIsLoading(false);
    }
  }, [token, statusFilter, categoryFilter, pinnedOnly, unreadOnly, appliedSearch, page, t.status.error]);

  useEffect(() => {
    void loadAnnouncements();
  }, [loadAnnouncements]);

  useEffect(() => {
    if (!token || !initialAnnouncementId) return;
    let cancelled = false;
    void fetchAnnouncementById(token, initialAnnouncementId)
      .then((res) => {
        if (!cancelled) {
          setDetailItem(res.announcement);
        }
      })
      .catch(() => {
        // Ignore invalid or inaccessible deep-link IDs without breaking the feed.
      });
    return () => {
      cancelled = true;
    };
  }, [token, initialAnnouncementId]);

  const openCreateModal = () => {
    setEditingItem(null);
    setForm(emptyFormState(facultyDepartment));
    setFormError(null);
    setFieldErrors({});
    setModalOpen(true);
  };

  const openEditModal = (item: AnnouncementItem) => {
    setEditingItem(item);
    setForm({
      title: item.title,
      titleTe: item.titleTe ?? '',
      body: item.body,
      bodyTe: item.bodyTe ?? '',
      category: item.category,
      targetDepartment: item.targetDepartment ?? (isFaculty ? facultyDepartment : ''),
      targetGraduationYear: item.targetGraduationYear !== null ? String(item.targetGraduationYear) : '',
      isPinned: item.isPinned,
      publishedAt: toDatetimeLocalValue(item.publishedAt),
    });
    setFormError(null);
    setFieldErrors({});
    setModalOpen(true);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!token) return;

    setFormError(null);
    setFieldErrors({});

    const gradYearTrimmed = form.targetGraduationYear.trim();
    let targetGraduationYear: number | null = null;
    if (gradYearTrimmed) {
      const parsedYear = Number(gradYearTrimmed);
      if (!Number.isInteger(parsedYear) || parsedYear < 1950 || parsedYear > 2100) {
        setFieldErrors({ targetGraduationYear: 'Graduation year must be an integer between 1950 and 2100.' });
        return;
      }
      targetGraduationYear = parsedYear;
    }

    let publishedAtIso: string | undefined;
    if (form.publishedAt.trim()) {
      const parsedDate = new Date(form.publishedAt);
      if (Number.isNaN(parsedDate.getTime())) {
        setFieldErrors({ publishedAt: 'Enter a valid date and time.' });
        return;
      }
      publishedAtIso = parsedDate.toISOString();
    }

    const basePayload = {
      title: form.title.trim(),
      titleTe: form.titleTe.trim() || null,
      body: form.body.trim(),
      bodyTe: form.bodyTe.trim() || null,
      category: form.category.trim().toLowerCase() || 'general',
      targetDepartment: isFaculty ? facultyDepartment : (form.targetDepartment.trim() || null),
      targetGraduationYear,
      isPinned: form.isPinned,
      ...(publishedAtIso ? { publishedAt: publishedAtIso } : {}),
    };

    setIsSubmitting(true);
    try {
      if (editingItem) {
        const res = await updateAnnouncement(token, editingItem.id, basePayload);
        showToast(t.modules.announcements.updateSuccess, 'success');
        if (detailItem?.id === res.announcement.id) {
          setDetailItem(res.announcement);
        }
      } else {
        await createAnnouncement(token, basePayload);
        showToast(t.modules.announcements.publishSuccess, 'success');
      }
      setModalOpen(false);
      await loadAnnouncements();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFormError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setFormError(err instanceof Error ? err.message : t.status.error);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!token || !archiveTarget) return;
    setIsArchiving(true);
    try {
      const res = await archiveAnnouncement(token, archiveTarget.id);
      showToast(t.modules.announcements.archiveSuccess, 'success');
      if (detailItem?.id === res.announcement.id) {
        setDetailItem(res.announcement);
      }
      setArchiveTarget(null);
      await loadAnnouncements();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setIsArchiving(false);
    }
  };

  const handleMarkRead = async (item: AnnouncementItem) => {
    if (!token || item.isRead || item.archivedAt) return;
    setMarkingId(item.id);
    try {
      const res = await markAnnouncementAsRead(token, item.id);
      showToast(t.modules.announcements.markReadSuccess, 'success');
      setItems((prev) =>
        prev.map((row) =>
          row.id === item.id
            ? {
                ...row,
                isRead: true,
                readAt: res.readAt,
                readCount:
                  row.readCount !== null && !res.alreadyRead ? row.readCount + 1 : row.readCount,
              }
            : row,
        ),
      );
      if (detailItem?.id === item.id) {
        setDetailItem((prev) =>
          prev
            ? {
                ...prev,
                isRead: true,
                readAt: res.readAt,
                readCount:
                  prev.readCount !== null && !res.alreadyRead ? prev.readCount + 1 : prev.readCount,
              }
            : prev,
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setMarkingId(null);
    }
  };

  const handleSearchSubmit = (event: FormEvent) => {
    event.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  const handleClearFilters = () => {
    setStatusFilter('active');
    setCategoryFilter('');
    setSearchInput('');
    setAppliedSearch('');
    setPinnedOnly(false);
    setUnreadOnly(false);
    setPage(1);
  };

  const nowMs = Date.now();

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            {t.modules.announcements.title}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{t.modules.announcements.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadAnnouncements()}
            disabled={isLoading}
            leftIcon={<RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />}
          >
            {t.actions.refresh}
          </Button>
          {canCreate && (
            <Button
              size="sm"
              onClick={openCreateModal}
              disabled={facultyMissingDept}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
            >
              {t.modules.announcements.createTitle}
            </Button>
          )}
        </div>
      </div>

      {facultyMissingDept && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 py-3 text-xs leading-relaxed text-[var(--warning-text)]"
        >
          {t.modules.announcements.departmentRequiredWarning}
        </div>
      )}

      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Announcement status">
            {(['active', 'archived', 'all'] as const).map((tab) => {
              const active = statusFilter === tab;
              const label =
                tab === 'active' ? t.status.active : tab === 'archived' ? t.status.archived : t.status.all;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setStatusFilter(tab);
                    setPage(1);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-[var(--text-muted)]" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t.modules.announcements.searchPlaceholder}
                aria-label={t.modules.announcements.searchPlaceholder}
                className="h-8 w-48 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-8 pr-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <input
              type="text"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              placeholder={t.modules.announcements.categoryLabel}
              aria-label={t.modules.announcements.categoryLabel}
              className="h-8 w-36 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={pinnedOnly}
                onChange={(e) => {
                  setPinnedOnly(e.target.checked);
                  setPage(1);
                }}
                className="rounded border-[var(--border-strong)] text-[var(--accent-text)] focus:ring-indigo-500"
              />
              {t.modules.announcements.pinnedOnlyLabel}
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={unreadOnly}
                onChange={(e) => {
                  setUnreadOnly(e.target.checked);
                  setPage(1);
                }}
                className="rounded border-[var(--border-strong)] text-[var(--accent-text)] focus:ring-indigo-500"
              />
              {t.modules.announcements.unreadOnlyLabel}
            </label>

            <Button type="submit" variant="secondary" size="sm">
              {t.actions.refresh}
            </Button>
            {(appliedSearch || categoryFilter || pinnedOnly || unreadOnly || statusFilter !== 'active') && (
              <Button variant="ghost" size="sm" onClick={handleClearFilters}>
                {t.actions.clearFilters}
              </Button>
            )}
          </form>
        </div>
      </div>

      <section className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        {isLoading ? (
          <div className="px-6 py-12 text-center text-sm text-[var(--text-muted)]">{t.status.loading}</div>
        ) : error ? (
          <EmptyState
            icon={<Megaphone className="h-5 w-5" />}
            title={errorCode === 'SCHEMA_MIGRATION_PENDING' ? t.modules.migrationBanner.title : t.status.error}
            description={error}
            action={
              <Button variant="secondary" size="sm" onClick={() => void loadAnnouncements()}>
                {t.actions.retry}
              </Button>
            }
          />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<Megaphone className="h-5 w-5" />}
            title={t.status.empty}
            description={t.modules.announcements.empty}
            action={
              canCreate && !facultyMissingDept ? (
                <Button size="sm" onClick={openCreateModal}>
                  {t.modules.announcements.createTitle}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <ul className="divide-y divide-[var(--border-subtle)]">
              {items.map((item) => {
                const isScheduled = new Date(item.publishedAt).getTime() > nowMs;
                const isArchived = Boolean(item.archivedAt);
                const localizedTitle = localize(item.title, item.titleTe);
                const localizedBody = localize(item.body, item.bodyTe);

                return (
                  <li key={item.id} className="p-5 sm:p-6">
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          {item.isPinned && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent-text)]">
                              <Pin className="h-3 w-3" />
                              {t.modules.announcements.pinnedLabel}
                            </span>
                          )}
                          <span className="rounded-md bg-[var(--bg-surface-muted)] px-2 py-0.5 font-medium capitalize text-[var(--text-secondary)]">
                            {item.category}
                          </span>
                          <span className="rounded-md bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[var(--text-secondary)] ring-1 ring-[var(--border-subtle)]">
                            {item.targetDepartment ?? t.modules.announcements.campusWide}
                          </span>
                          <span className="rounded-md bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[var(--text-secondary)] ring-1 ring-[var(--border-subtle)]">
                            {item.targetGraduationYear ?? t.modules.announcements.allYears}
                          </span>
                          {isScheduled && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-[var(--warning-bg)] px-2 py-0.5 font-medium text-[var(--warning-text)]">
                              <Clock className="h-3 w-3" />
                              {t.modules.announcements.scheduledBadge}
                            </span>
                          )}
                          {isArchived && (
                            <span className="rounded-md bg-[var(--bg-surface-muted)] px-2 py-0.5 font-medium text-[var(--text-secondary)]">
                              {t.status.archived}
                            </span>
                          )}
                          {item.isRead ? (
                            <span className="inline-flex items-center gap-1 font-medium text-[var(--success-text)]">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {t.modules.announcements.readBadge}
                            </span>
                          ) : (
                            <span className="font-semibold text-[var(--accent-text)]">
                              {t.modules.announcements.unreadBadge}
                            </span>
                          )}
                        </div>

                        <h2 className="text-base font-semibold text-[var(--text-primary)]">{localizedTitle}</h2>
                        <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--text-secondary)]">
                          {localizedBody}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-[var(--text-muted)]">
                          {item.author && (
                            <span>
                              {t.modules.announcements.authorLabel}:{' '}
                              <span className="font-medium text-[var(--text-secondary)]">{item.author.fullName}</span>{' '}
                              ({t.roles[item.author.role]})
                            </span>
                          )}
                          <span>
                            {t.modules.announcements.publishedLabel}: {formatDateTime(item.publishedAt)}
                          </span>
                          {item.readCount !== null && (
                            <span className="inline-flex items-center gap-1 tabular-nums text-[var(--text-secondary)]">
                              <Eye className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                              {item.readCount} {t.modules.announcements.readCountLabel}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                        {!item.isRead && !isArchived && !isScheduled && (
                          <Button
                            variant="secondary"
                            size="sm"
                            loading={markingId === item.id}
                            onClick={() => void handleMarkRead(item)}
                            leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                          >
                            {t.modules.announcements.markReadAction}
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setDetailItem(item)}
                        >
                          {t.actions.viewDetails}
                        </Button>
                        {item.canManage && !isArchived && (
                          <>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => openEditModal(item)}
                              leftIcon={<Pencil className="h-3.5 w-3.5" />}
                            >
                              {t.actions.edit}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setArchiveTarget(item)}
                              leftIcon={<Archive className="h-3.5 w-3.5" />}
                            >
                              {t.actions.archive}
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            <Pagination
              pagination={pagination}
              onPageChange={(nextPage) => setPage(nextPage)}
              disabled={isLoading}
              itemLabel="announcements"
            />
          </>
        )}
      </section>

      <Modal
        open={modalOpen}
        onClose={() => (isSubmitting ? undefined : setModalOpen(false))}
        title={editingItem ? t.modules.announcements.editTitle : t.modules.announcements.createTitle}
        size="lg"
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setModalOpen(false)}
              disabled={isSubmitting}
            >
              {t.actions.cancel}
            </Button>
            <Button
              type="submit"
              form="announcement-form"
              size="sm"
              loading={isSubmitting}
            >
              {editingItem ? t.actions.save : t.actions.publish}
            </Button>
          </>
        }
      >
        <form id="announcement-form" onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div role="alert" className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]">
              {formError}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="ann-title" className="block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.announcements.titleLabel} *
              </label>
              <input
                id="ann-title"
                type="text"
                required
                minLength={3}
                maxLength={160}
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                className="mt-1 block w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              {fieldErrors['title'] && (
                <p className="mt-1 text-xs text-[var(--danger-text)]">{fieldErrors['title']}</p>
              )}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="ann-title-te" className="block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.announcements.titleTeLabel}
              </label>
              <input
                id="ann-title-te"
                type="text"
                maxLength={220}
                value={form.titleTe}
                onChange={(e) => setForm((f) => ({ ...f, titleTe: e.target.value }))}
                className="mt-1 block w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              {fieldErrors['titleTe'] && (
                <p className="mt-1 text-xs text-[var(--danger-text)]">{fieldErrors['titleTe']}</p>
              )}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="ann-body" className="block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.announcements.bodyLabel} *
              </label>
              <textarea
                id="ann-body"
                rows={4}
                required
                minLength={5}
                maxLength={5000}
                value={form.body}
                onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
                className="mt-1 block w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              {fieldErrors['body'] && (
                <p className="mt-1 text-xs text-[var(--danger-text)]">{fieldErrors['body']}</p>
              )}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="ann-body-te" className="block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.announcements.bodyTeLabel}
              </label>
              <textarea
                id="ann-body-te"
                rows={3}
                maxLength={6000}
                value={form.bodyTe}
                onChange={(e) => setForm((f) => ({ ...f, bodyTe: e.target.value }))}
                className="mt-1 block w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              {fieldErrors['bodyTe'] && (
                <p className="mt-1 text-xs text-[var(--danger-text)]">{fieldErrors['bodyTe']}</p>
              )}
            </div>

            <div>
              <label htmlFor="ann-category" className="block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.announcements.categoryLabel}
              </label>
              <input
                id="ann-category"
                type="text"
                minLength={2}
                maxLength={40}
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                className="mt-1 block w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              {fieldErrors['category'] && (
                <p className="mt-1 text-xs text-[var(--danger-text)]">{fieldErrors['category']}</p>
              )}
            </div>

            <div>
              <label htmlFor="ann-dept" className="block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.announcements.departmentLabel}
              </label>
              <input
                id="ann-dept"
                type="text"
                maxLength={100}
                disabled={isFaculty}
                placeholder={t.modules.announcements.campusWide}
                value={isFaculty ? facultyDepartment : form.targetDepartment}
                onChange={(e) => setForm((f) => ({ ...f, targetDepartment: e.target.value }))}
                className="mt-1 block w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-sm text-[var(--text-primary)] disabled:bg-[var(--bg-surface-muted)] disabled:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              {isFaculty && (
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {t.modules.announcements.departmentLockedHint}
                </p>
              )}
              {fieldErrors['targetDepartment'] && (
                <p className="mt-1 text-xs text-[var(--danger-text)]">{fieldErrors['targetDepartment']}</p>
              )}
            </div>

            <div>
              <label htmlFor="ann-year" className="block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.announcements.graduationYearLabel}
              </label>
              <input
                id="ann-year"
                type="number"
                min={1950}
                max={2100}
                placeholder={t.modules.announcements.allYears}
                value={form.targetGraduationYear}
                onChange={(e) => setForm((f) => ({ ...f, targetGraduationYear: e.target.value }))}
                className="mt-1 block w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              {fieldErrors['targetGraduationYear'] && (
                <p className="mt-1 text-xs text-[var(--danger-text)]">{fieldErrors['targetGraduationYear']}</p>
              )}
            </div>

            <div>
              <label htmlFor="ann-published-at" className="block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.announcements.publishedAtLabel}
              </label>
              <input
                id="ann-published-at"
                type="datetime-local"
                value={form.publishedAt}
                onChange={(e) => setForm((f) => ({ ...f, publishedAt: e.target.value }))}
                className="mt-1 block w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                {t.modules.announcements.publishedAtHint}
              </p>
              {fieldErrors['publishedAt'] && (
                <p className="mt-1 text-xs text-[var(--danger-text)]">{fieldErrors['publishedAt']}</p>
              )}
            </div>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={form.isPinned}
              onChange={(e) => setForm((f) => ({ ...f, isPinned: e.target.checked }))}
              className="rounded border-[var(--border-strong)] text-[var(--accent-text)] focus:ring-indigo-500"
            />
            {t.modules.announcements.pinAnnouncement}
          </label>
        </form>
      </Modal>

      <Modal
        open={Boolean(detailItem)}
        onClose={() => setDetailItem(null)}
        title={detailItem ? localize(detailItem.title, detailItem.titleTe) : ''}
        size="lg"
        footer={
          detailItem ? (
            <>
              {!detailItem.isRead &&
                !detailItem.archivedAt &&
                new Date(detailItem.publishedAt).getTime() <= nowMs && (
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={markingId === detailItem.id}
                    onClick={() => void handleMarkRead(detailItem)}
                    leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                  >
                    {t.modules.announcements.markReadAction}
                  </Button>
                )}
              <Button variant="primary" size="sm" onClick={() => setDetailItem(null)}>
                {t.actions.close}
              </Button>
            </>
          ) : undefined
        }
      >
        {detailItem && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-md bg-[var(--bg-surface-muted)] px-2 py-0.5 font-medium capitalize text-[var(--text-secondary)]">
                {detailItem.category}
              </span>
              <span className="rounded-md bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[var(--text-secondary)] ring-1 ring-[var(--border-subtle)]">
                {detailItem.targetDepartment ?? t.modules.announcements.campusWide}
              </span>
              <span className="rounded-md bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[var(--text-secondary)] ring-1 ring-[var(--border-subtle)]">
                {detailItem.targetGraduationYear ?? t.modules.announcements.allYears}
              </span>
              {detailItem.archivedAt && (
                <span className="rounded-md bg-[var(--bg-surface-muted)] px-2 py-0.5 font-medium text-[var(--text-secondary)]">
                  {t.status.archived}
                </span>
              )}
            </div>
            <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--text-secondary)]">
              {localize(detailItem.body, detailItem.bodyTe)}
            </p>
            <div className="border-t border-[var(--border-subtle)] pt-3 text-xs text-[var(--text-muted)]">
              {detailItem.author && (
                <p>
                  {t.modules.announcements.authorLabel}: {detailItem.author.fullName} (
                  {t.roles[detailItem.author.role]})
                </p>
              )}
              <p className="mt-1">
                {t.modules.announcements.publishedLabel}: {formatDateTime(detailItem.publishedAt)}
              </p>
              {detailItem.readCount !== null && (
                <p className="mt-1 tabular-nums">
                  {detailItem.readCount} {t.modules.announcements.readCountLabel}
                </p>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        onConfirm={() => void handleConfirmArchive()}
        title={t.modules.announcements.archiveConfirmTitle}
        description={t.modules.announcements.archiveConfirmBody}
        confirmLabel={t.actions.archive}
        cancelLabel={t.actions.cancel}
        loading={isArchiving}
      />
    </div>
  );
}
