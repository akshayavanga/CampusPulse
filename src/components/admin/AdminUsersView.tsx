import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Eye,
  RefreshCw,
  Search,
  ShieldAlert,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  ApiClientError,
  fetchAdminUserDetail,
  fetchAdminUsersPaginated,
  revokeAdminUserSessions,
  updateAdminUserRole,
  updateAdminUserStatus,
} from '../../services/api.ts';
import type {
  AdminUserDetail,
  AuthUser,
  PaginationMeta,
  UserRole,
} from '../../types/api.ts';
import {
  ROLE_LABELS,
  ROLE_OPTIONS,
  formatDateShort,
  formatDateTime,
} from '../../utils/format.ts';
import { Button } from '../ui/Button.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { Modal } from '../ui/Modal.tsx';
import { Pagination } from '../ui/Pagination.tsx';
import { StatusLabel } from '../ui/StatusLabel.tsx';
import { useToast } from '../ui/ToastProvider.tsx';

type PendingAction =
  | { kind: 'role'; user: AuthUser; nextRole: UserRole }
  | { kind: 'status'; user: AuthUser; nextActive: boolean }
  | { kind: 'revoke-sessions'; user: AuthUser };

const DEFAULT_PAGINATION: PaginationMeta = {
  page: 1,
  pageSize: 20,
  total: 0,
  totalPages: 1,
};

export function AdminUsersView() {
  const { token, user: currentUser, clearLocalSession } = useAuth();
  const { showToast } = useToast();

  // Filter controls
  const [searchDraft, setSearchDraft] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<UserRole | ''>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [page, setPage] = useState(1);

  // List state
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>(DEFAULT_PAGINATION);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Detail modal state
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<AdminUserDetail | null>(null);

  // Action confirmation state
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const loadUsers = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetchAdminUsersPaginated(token, {
        search: appliedSearch || undefined,
        role: roleFilter || undefined,
        isActive:
          statusFilter === 'all' ? undefined : statusFilter === 'active',
        page,
        pageSize: 20,
      });
      setUsers(response.users);
      setPagination(response.pagination);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearLocalSession();
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to load users.');
    } finally {
      setLoading(false);
    }
  }, [token, appliedSearch, roleFilter, statusFilter, page, clearLocalSession]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  // Debounce search query cleanly
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const trimmed = searchDraft.trim();
      setAppliedSearch((prev) => {
        if (prev !== trimmed) {
          setPage(1);
          return trimmed;
        }
        return prev;
      });
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchDraft]);

  const openUserDetail = useCallback(
    async (userId: number) => {
      if (!token) return;
      setDetailOpen(true);
      setDetailLoading(true);
      setDetailError(null);
      setSelectedDetail(null);
      try {
        const response = await fetchAdminUserDetail(token, userId);
        setSelectedDetail(response.user);
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 401) {
          clearLocalSession();
          return;
        }
        setDetailError(err instanceof Error ? err.message : 'Unable to load user details.');
      } finally {
        setDetailLoading(false);
      }
    },
    [token, clearLocalSession],
  );

  const hasFilters = Boolean(appliedSearch || roleFilter || statusFilter !== 'all');

  const clearFilters = () => {
    setSearchDraft('');
    setAppliedSearch('');
    setRoleFilter('');
    setStatusFilter('all');
    setPage(1);
  };

  const handleConfirmAction = async () => {
    if (!token || !pendingAction) return;
    setActionLoading(true);
    setError(null);

    try {
      if (pendingAction.kind === 'role') {
        const updated = await updateAdminUserRole(
          token,
          pendingAction.user.id,
          pendingAction.nextRole,
        );
        setUsers((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
        if (selectedDetail && selectedDetail.id === updated.id) {
          setSelectedDetail({ ...selectedDetail, role: updated.role });
        }
        showToast(
          `Updated ${updated.fullName} to ${ROLE_LABELS[updated.role]}.`,
          'success',
        );
      } else if (pendingAction.kind === 'status') {
        const result = await updateAdminUserStatus(
          token,
          pendingAction.user.id,
          pendingAction.nextActive,
        );
        setUsers((prev) =>
          prev.map((row) => (row.id === result.user.id ? result.user : row)),
        );
        if (selectedDetail && selectedDetail.id === result.user.id) {
          setSelectedDetail({
            ...selectedDetail,
            isActive: result.user.isActive,
            activeSessionCount: result.user.isActive
              ? selectedDetail.activeSessionCount
              : 0,
          });
        }
        const statusMsg = result.user.isActive
          ? `Reactivated ${result.user.fullName}.`
          : `Deactivated ${result.user.fullName}${
              result.revokedSessionsCount > 0
                ? ` and revoked ${result.revokedSessionsCount} session${
                    result.revokedSessionsCount === 1 ? '' : 's'
                  }.`
                : '.'
            }`;
        showToast(statusMsg, 'success');
      } else if (pendingAction.kind === 'revoke-sessions') {
        const result = await revokeAdminUserSessions(token, pendingAction.user.id);
        if (selectedDetail && selectedDetail.id === pendingAction.user.id) {
          setSelectedDetail({
            ...selectedDetail,
            activeSessionCount: result.currentSessionPreserved ? 1 : 0,
          });
        }
        const msg =
          result.revokedSessionsCount > 0
            ? `Revoked ${result.revokedSessionsCount} session${
                result.revokedSessionsCount === 1 ? '' : 's'
              } for ${pendingAction.user.fullName}.${
                result.currentSessionPreserved ? ' Your current session stayed active.' : ''
              }`
            : `No other active sessions found for ${pendingAction.user.fullName}.`;
        showToast(msg, 'success');
      }
      setPendingAction(null);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearLocalSession();
        return;
      }
      const message = err instanceof Error ? err.message : 'Unable to complete action.';
      setError(message);
      showToast(message, 'error');
      setPendingAction(null);
    } finally {
      setActionLoading(false);
    }
  };

  const confirmMeta = (() => {
    if (!pendingAction) return null;
    if (pendingAction.kind === 'role') {
      return {
        title: 'Update user role?',
        description: `Change ${pendingAction.user.fullName} (${pendingAction.user.email}) from ${ROLE_LABELS[pendingAction.user.role]} to ${ROLE_LABELS[pendingAction.nextRole]}. This change is audited.`,
        confirmLabel: 'Update Role',
        tone: 'primary' as const,
      };
    }
    if (pendingAction.kind === 'status') {
      if (pendingAction.nextActive) {
        return {
          title: 'Reactivate account?',
          description: `Allow ${pendingAction.user.fullName} (${pendingAction.user.email}) to sign in again. This action is audited.`,
          confirmLabel: 'Reactivate',
          tone: 'primary' as const,
        };
      }
      return {
        title: 'Deactivate account?',
        description: `${pendingAction.user.fullName} (${pendingAction.user.email}) will be blocked from signing in and all of their active sessions will be revoked immediately.`,
        confirmLabel: 'Deactivate Account',
        tone: 'danger' as const,
      };
    }
    return {
      title: 'Revoke active sessions?',
      description:
        pendingAction.user.id === currentUser?.id
          ? 'Revoke all of your other active sessions. Your current browser session will remain active.'
          : `Immediately revoke all active sessions for ${pendingAction.user.fullName} (${pendingAction.user.email}).`,
      confirmLabel: 'Revoke Sessions',
      tone: 'danger' as const,
    };
  })();

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            User Management
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
            Search campus accounts, govern roles, manage account status, and revoke active sessions.
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Administrators cannot change their own role or deactivate themselves, and the last
            active administrator cannot be demoted or deactivated. All rules are enforced server-side.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void loadUsers()}
          disabled={loading}
          leftIcon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}
        >
          Refresh
        </Button>
      </section>

      <section className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        {/* Search and filter toolbar */}
        <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] px-6 py-4 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="search"
              aria-label="Search users by name or email"
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              placeholder="Search by name, email, or department…"
              className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] pr-3 pl-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by role"
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value as UserRole | '');
                setPage(1);
              }}
              className="h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
            >
              <option value="">All roles</option>
              {ROLE_OPTIONS.map((roleOpt) => (
                <option key={roleOpt} value={roleOpt}>
                  {ROLE_LABELS[roleOpt]}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by account status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'all' | 'active' | 'inactive');
                setPage(1);
              }}
              className="h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
            >
              <option value="all">All statuses</option>
              <option value="active">Active only</option>
              <option value="inactive">Deactivated only</option>
            </select>

            {hasFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={clearFilters}
                leftIcon={<X className="h-3.5 w-3.5" />}
              >
                Clear
              </Button>
            )}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 border-b border-[var(--danger-border)] bg-[var(--danger-bg)] px-6 py-3 text-xs text-[var(--danger-text)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger-text)]" />
            <span>{error}</span>
          </div>
        )}

        {loading && users.length === 0 ? (
          <div className="space-y-3 p-6" aria-busy="true">
            <div className="h-11 animate-pulse rounded-md bg-[var(--bg-surface-muted)]" />
            <div className="h-11 animate-pulse rounded-md bg-[var(--bg-surface-muted)]" />
            <div className="h-11 animate-pulse rounded-md bg-[var(--bg-surface-muted)]" />
          </div>
        ) : users.length === 0 ? (
          <EmptyState
            icon={<Users className="h-5 w-5" />}
            title={hasFilters ? 'No matching users' : 'No users found'}
            description={
              hasFilters
                ? 'Try adjusting your search query or clearing the active filters.'
                : 'Registered campus accounts will appear here.'
            }
            action={
              hasFilters ? (
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-xs font-medium text-[var(--text-muted)]">
                  <th className="px-6 py-3">User</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Last Sign-In</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {users.map((row) => {
                  const isSelf = row.id === currentUser?.id;
                  return (
                    <tr key={row.id} className="hover:bg-[var(--bg-surface-hover)]">
                      <td className="px-6 py-3 text-xs">
                        <p className="font-medium text-[var(--text-primary)]">
                          {row.fullName}
                          {isSelf ? (
                            <span className="ml-1.5 text-[var(--accent-text)]">(You)</span>
                          ) : null}
                        </p>
                        <p className="font-mono text-[var(--text-muted)]">{row.email}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                        {row.department ?? '—'}
                      </td>
                      <td className="px-4 py-3">
                        {isSelf ? (
                          <span className="text-xs font-medium text-[var(--text-secondary)]">
                            {ROLE_LABELS[row.role]}
                          </span>
                        ) : (
                          <select
                            aria-label={`Role for ${row.email}`}
                            value={row.role}
                            onChange={(e) => {
                              const nextRole = e.target.value as UserRole;
                              if (nextRole !== row.role) {
                                setPendingAction({ kind: 'role', user: row, nextRole });
                              }
                            }}
                            className="h-8 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                          >
                            {ROLE_OPTIONS.map((roleOpt) => (
                              <option key={roleOpt} value={roleOpt}>
                                {ROLE_LABELS[roleOpt]}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusLabel
                          active={row.isActive}
                          activeLabel="Active"
                          inactiveLabel="Deactivated"
                        />
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                        {formatDateTime(row.lastLoginAt)}
                      </td>
                      <td className="px-6 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void openUserDetail(row.id)}
                            leftIcon={<Eye className="h-3.5 w-3.5" />}
                          >
                            View
                          </Button>
                          {!isSelf && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() =>
                                setPendingAction({
                                  kind: 'status',
                                  user: row,
                                  nextActive: !row.isActive,
                                })
                              }
                              leftIcon={
                                row.isActive ? (
                                  <UserX className="h-3.5 w-3.5 text-[var(--danger-text)]" />
                                ) : (
                                  <UserCheck className="h-3.5 w-3.5 text-[var(--success-text)]" />
                                )
                              }
                            >
                              {row.isActive ? 'Deactivate' : 'Reactivate'}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <Pagination
          pagination={pagination}
          onPageChange={setPage}
          disabled={loading}
          itemLabel="users"
        />
      </section>

      {/* User Detail Modal */}
      <Modal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title={selectedDetail ? selectedDetail.fullName : 'User Details'}
        description={
          selectedDetail
            ? `${selectedDetail.email} · ID #${selectedDetail.id}`
            : 'Loading safe account details.'
        }
        size="lg"
        footer={
          selectedDetail ? (
            <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              {selectedDetail.id === currentUser?.id &&
              selectedDetail.activeSessionCount <= 1 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  Only your current session is active. Use Sign Out to end it.
                </p>
              ) : (
                <span />
              )}
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setPendingAction({
                      kind: 'revoke-sessions',
                      user: selectedDetail,
                    })
                  }
                  disabled={
                    selectedDetail.activeSessionCount === 0 ||
                    (selectedDetail.id === currentUser?.id &&
                      selectedDetail.activeSessionCount <= 1)
                  }
                  leftIcon={<ShieldAlert className="h-3.5 w-3.5" />}
                >
                  Revoke Sessions
                </Button>
                {selectedDetail.id !== currentUser?.id && (
                  <Button
                    variant={selectedDetail.isActive ? 'danger' : 'primary'}
                    size="sm"
                    onClick={() =>
                      setPendingAction({
                        kind: 'status',
                        user: selectedDetail,
                        nextActive: !selectedDetail.isActive,
                      })
                    }
                  >
                    {selectedDetail.isActive ? 'Deactivate Account' : 'Reactivate Account'}
                  </Button>
                )}
                <Button variant="secondary" size="sm" onClick={() => setDetailOpen(false)}>
                  Close
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => setDetailOpen(false)}>
              Close
            </Button>
          )
        }
      >
        {detailLoading ? (
          <div className="space-y-3 py-4" aria-busy="true">
            <div className="h-5 w-48 animate-pulse rounded bg-[var(--bg-surface-muted)]" />
            <div className="h-24 animate-pulse rounded-lg bg-[var(--bg-surface-muted)]" />
          </div>
        ) : detailError ? (
          <div role="alert" className="flex items-start gap-2.5 text-sm text-[var(--danger-text)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{detailError}</span>
          </div>
        ) : selectedDetail ? (
          <div className="space-y-5">
            <dl className="grid gap-4 sm:grid-cols-2 text-xs">
              <div>
                <dt className="text-[var(--text-muted)]">Role</dt>
                <dd className="mt-1 font-medium text-[var(--text-primary)]">
                  {ROLE_LABELS[selectedDetail.role]}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Account status</dt>
                <dd className="mt-1">
                  <StatusLabel
                    active={selectedDetail.isActive}
                    activeLabel="Active"
                    inactiveLabel="Deactivated"
                  />
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Active sessions</dt>
                <dd className="mt-1 font-mono font-medium text-[var(--text-primary)] tabular-nums">
                  {selectedDetail.activeSessionCount}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Department</dt>
                <dd className="mt-1 font-medium text-[var(--text-primary)]">
                  {selectedDetail.department ?? 'Not specified'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Graduation year</dt>
                <dd className="mt-1 font-mono text-[var(--text-primary)] tabular-nums">
                  {selectedDetail.graduationYear ?? 'Not specified'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Last sign-in</dt>
                <dd className="mt-1 font-mono text-[var(--text-secondary)] tabular-nums">
                  {formatDateTime(selectedDetail.lastLoginAt)}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Created</dt>
                <dd className="mt-1 font-mono text-[var(--text-secondary)] tabular-nums">
                  {formatDateShort(selectedDetail.createdAt)}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Updated</dt>
                <dd className="mt-1 font-mono text-[var(--text-secondary)] tabular-nums">
                  {formatDateTime(selectedDetail.updatedAt)}
                </dd>
              </div>
            </dl>

            <div className="border-t border-[var(--border-subtle)] pt-4 text-xs">
              <h3 className="font-medium text-[var(--text-muted)]">Bio</h3>
              <p className="mt-1.5 leading-relaxed text-[var(--text-primary)]">
                {selectedDetail.bio || 'No bio provided.'}
              </p>
            </div>

            <div className="border-t border-[var(--border-subtle)] pt-4 text-xs">
              <h3 className="font-medium text-[var(--text-muted)]">Interests</h3>
              <p className="mt-1.5 leading-relaxed text-[var(--text-primary)]">
                {selectedDetail.interests.length > 0
                  ? selectedDetail.interests.join(' · ')
                  : 'No interests listed.'}
              </p>
            </div>
          </div>
        ) : null}
      </Modal>

      {confirmMeta && (
        <ConfirmDialog
          open={pendingAction !== null}
          onClose={() => setPendingAction(null)}
          onConfirm={() => void handleConfirmAction()}
          title={confirmMeta.title}
          description={confirmMeta.description}
          confirmLabel={confirmMeta.confirmLabel}
          tone={confirmMeta.tone}
          loading={actionLoading}
        />
      )}
    </div>
  );
}
