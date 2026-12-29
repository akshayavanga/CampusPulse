import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useI18n } from '../../i18n/I18nContext.tsx';
import {
  acknowledgeEmergencyAlert,
  ApiClientError,
  createEmergencyAlert,
  fetchAlertCompliance,
  fetchAlerts,
  resolveEmergencyAlert,
} from '../../services/api.ts';
import type {
  AlertAckStatus,
  AlertComplianceResponse,
  AlertSeverity,
  EmergencyAlertItem,
  PaginationMeta,
  UserRole,
} from '../../types/api.ts';
import { formatDateTime } from '../../utils/format.ts';
import { Button } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { Modal } from '../ui/Modal.tsx';
import { Pagination } from '../ui/Pagination.tsx';
import { useToast } from '../ui/ToastProvider.tsx';

interface AlertsViewProps {
  onMutated?: () => Promise<void>;
}

const SEVERITY_STYLES: Record<AlertSeverity, string> = {
  critical: 'text-[var(--danger-text)] bg-[var(--danger-bg)] ring-[var(--danger-border)]',
  high: 'text-[var(--warning-text)] bg-[var(--warning-bg)] ring-[var(--warning-border)]',
  medium: 'text-[var(--accent-text)] bg-[var(--accent-soft)] ring-[var(--info-border)]',
  low: 'text-[var(--text-secondary)] bg-[var(--bg-surface-muted)] ring-[var(--border-subtle)]',
};

export function AlertsView({ onMutated }: AlertsViewProps) {
  const { token, user } = useAuth();
  const { t, localize } = useI18n();
  const { showToast } = useToast();

  const isAdmin = user?.role === 'admin';
  const isFaculty = user?.role === 'faculty';
  const canBroadcast = isAdmin || isFaculty;
  const facultyMissingDept = isFaculty && !user?.department?.trim();

  const [statusTab, setStatusTab] = useState<'active' | 'resolved' | 'all'>('active');
  const [severityFilter, setSeverityFilter] = useState<AlertSeverity | ''>('');
  const [page, setPage] = useState(1);

  const [alerts, setAlerts] = useState<EmergencyAlertItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 20,
    total: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [titleTe, setTitleTe] = useState('');
  const [message, setMessage] = useState('');
  const [messageTe, setMessageTe] = useState('');
  const [instructions, setInstructions] = useState('');
  const [instructionsTe, setInstructionsTe] = useState('');
  const [severity, setSeverity] = useState<AlertSeverity>('high');
  const [targetDepartment, setTargetDepartment] = useState('');
  const [targetGraduationYear, setTargetGraduationYear] = useState('');
  const [targetRole, setTargetRole] = useState<UserRole | ''>('');

  // Acknowledge modal state
  const [ackTarget, setAckTarget] = useState<EmergencyAlertItem | null>(null);
  const [ackStatus, setAckStatus] = useState<AlertAckStatus>('safe');
  const [ackNote, setAckNote] = useState('');
  const [acking, setAcking] = useState(false);

  // Resolve modal state
  const [resolveTarget, setResolveTarget] = useState<EmergencyAlertItem | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');
  const [resolving, setResolving] = useState(false);

  // Compliance roster modal state
  const [complianceTarget, setComplianceTarget] = useState<EmergencyAlertItem | null>(null);
  const [complianceData, setComplianceData] = useState<AlertComplianceResponse | null>(null);
  const [compliancePage, setCompliancePage] = useState(1);
  const [complianceLoading, setComplianceLoading] = useState(false);
  const [complianceError, setComplianceError] = useState<string | null>(null);

  const severityLabel = (value: AlertSeverity) => {
    switch (value) {
      case 'critical':
        return t.modules.alerts.severityCritical;
      case 'high':
        return t.modules.alerts.severityHigh;
      case 'medium':
        return t.modules.alerts.severityMedium;
      case 'low':
        return t.modules.alerts.severityLow;
    }
  };

  const ackLabel = (value: AlertAckStatus) => {
    switch (value) {
      case 'safe':
        return t.status.safe;
      case 'need_help':
        return t.status.needHelp;
      case 'acknowledged':
        return t.status.acknowledged;
    }
  };

  const loadAlerts = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAlerts(token, {
        status: statusTab,
        severity: severityFilter || undefined,
        page,
        pageSize: 20,
      });
      setAlerts(data.alerts);
      setPagination(data.pagination);
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : t.status.error;
      setError(msg);
      setAlerts([]);
    } finally {
      setLoading(false);
    }
  }, [token, statusTab, severityFilter, page, t.status.error]);

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  const loadCompliance = useCallback(
    async (alertId: number, targetPage: number) => {
      if (!token) return;
      setComplianceLoading(true);
      setComplianceError(null);
      try {
        const data = await fetchAlertCompliance(token, alertId, { page: targetPage, pageSize: 25 });
        setComplianceData(data);
      } catch (err) {
        setComplianceError(err instanceof Error ? err.message : t.status.error);
        setComplianceData(null);
      } finally {
        setComplianceLoading(false);
      }
    },
    [token, t.status.error],
  );

  const openCompliance = (alert: EmergencyAlertItem) => {
    setComplianceTarget(alert);
    setCompliancePage(1);
    void loadCompliance(alert.id, 1);
  };

  const openCreateModal = () => {
    setTitle('');
    setTitleTe('');
    setMessage('');
    setMessageTe('');
    setInstructions('');
    setInstructionsTe('');
    setSeverity('high');
    setTargetDepartment(isFaculty ? (user?.department ?? '') : '');
    setTargetGraduationYear('');
    setTargetRole('');
    setCreateOpen(true);
  };

  const handleBroadcast = async (event: FormEvent) => {
    event.preventDefault();
    if (!token) return;
    setCreating(true);
    try {
      const parsedYear = targetGraduationYear.trim() ? Number(targetGraduationYear.trim()) : null;
      await createEmergencyAlert(token, {
        title,
        titleTe: titleTe.trim() || null,
        message,
        messageTe: messageTe.trim() || null,
        instructions: instructions.trim() || null,
        instructionsTe: instructionsTe.trim() || null,
        severity,
        targetDepartment: isFaculty ? user?.department ?? null : targetDepartment.trim() || null,
        targetGraduationYear: parsedYear && Number.isInteger(parsedYear) ? parsedYear : null,
        targetRole: targetRole || null,
      });
      showToast(t.modules.alerts.broadcastSuccess, 'success');
      setCreateOpen(false);
      setStatusTab('active');
      setPage(1);
      await loadAlerts();
      await onMutated?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleAcknowledgeSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !ackTarget) return;
    setAcking(true);
    try {
      await acknowledgeEmergencyAlert(token, ackTarget.id, {
        status: ackStatus,
        note: ackNote.trim() || null,
      });
      showToast(t.modules.alerts.ackSuccess, 'success');
      setAckTarget(null);
      await loadAlerts();
      await onMutated?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setAcking(false);
    }
  };

  const handleResolveSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !resolveTarget) return;
    setResolving(true);
    try {
      await resolveEmergencyAlert(token, resolveTarget.id, resolutionNote.trim() || null);
      showToast(t.modules.alerts.resolveSuccess, 'success');
      setResolveTarget(null);
      setResolutionNote('');
      await loadAlerts();
      await onMutated?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setResolving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            {t.modules.alerts.title}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{t.modules.alerts.subtitle}</p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => void loadAlerts()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t.actions.refresh}
          </Button>
          {canBroadcast && (
            <Button
              variant="danger"
              size="sm"
              onClick={openCreateModal}
              disabled={facultyMissingDept}
            >
              <Plus className="h-4 w-4" />
              {t.modules.alerts.broadcastAlert}
            </Button>
          )}
        </div>
      </div>

      {facultyMissingDept && (
        <div className="rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 py-3 text-sm text-[var(--warning-text)]">
          {t.modules.alerts.departmentRequiredWarning}
        </div>
      )}

      {/* Filter bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-lg bg-[var(--bg-surface-muted)] p-1" role="tablist">
          {(['active', 'resolved', 'all'] as const).map((tab) => {
            const label =
              tab === 'active'
                ? t.status.active
                : tab === 'resolved'
                  ? t.status.resolved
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

        <div className="flex items-center gap-2">
          <label htmlFor="alert-severity-filter" className="text-xs font-medium text-[var(--text-muted)]">
            {t.modules.alerts.severityLabel}
          </label>
          <select
            id="alert-severity-filter"
            value={severityFilter}
            onChange={(e) => {
              setSeverityFilter(e.target.value as AlertSeverity | '');
              setPage(1);
            }}
            className="h-9 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
          >
            <option value="">{t.status.all}</option>
            <option value="critical">{t.modules.alerts.severityCritical}</option>
            <option value="high">{t.modules.alerts.severityHigh}</option>
            <option value="medium">{t.modules.alerts.severityMedium}</option>
            <option value="low">{t.modules.alerts.severityLow}</option>
          </select>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center text-sm text-[var(--text-muted)]">
          {t.status.loading}
        </div>
      ) : error ? (
        <div className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-6 text-sm text-[var(--danger-text)]">
          <p className="font-medium">{error}</p>
        </div>
      ) : alerts.length === 0 ? (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <EmptyState
            icon={<ShieldAlert className="h-5 w-5" />}
            title={
              statusTab === 'resolved'
                ? t.modules.alerts.noResolvedAlerts
                : t.modules.alerts.noActiveAlerts
            }
            description={t.modules.alerts.subtitle}
          />
        </div>
      ) : (
        <div className="space-y-4">
          {alerts.map((alert) => {
            const instructionsText = localize(alert.instructions ?? '', alert.instructionsTe);
            return (
              <article
                key={alert.id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:p-6"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold ring-1 ring-inset ${SEVERITY_STYLES[alert.severity]}`}
                      >
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        {severityLabel(alert.severity)}
                      </span>
                      <span className="font-medium text-[var(--text-secondary)]">
                        {alert.targetDepartment ?? t.modules.alerts.campusWide}
                      </span>
                      {alert.targetGraduationYear && (
                        <span className="text-[var(--text-muted)] tabular-nums">
                          · {alert.targetGraduationYear}
                        </span>
                      )}
                      {alert.targetRole && (
                        <span className="text-[var(--text-muted)]">· {t.roles[alert.targetRole]}</span>
                      )}
                      <span className="text-[var(--text-muted)]">·</span>
                      <span
                        className={`font-medium ${
                          alert.status === 'active' ? 'text-[var(--danger-text)]' : 'text-[var(--success-text)]'
                        }`}
                      >
                        {alert.status === 'active' ? t.status.active : t.status.resolved}
                      </span>
                    </div>

                    <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                      {localize(alert.title, alert.titleTe)}
                    </h2>
                    <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--text-secondary)]">
                      {localize(alert.message, alert.messageTe)}
                    </p>

                    {instructionsText.trim().length > 0 && (
                      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-4 py-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                        {instructionsText}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-[var(--text-muted)]">
                      <span>{formatDateTime(alert.createdAt)}</span>
                      {alert.author && (
                        <span>
                          {alert.author.fullName} ({t.roles[alert.author.role]})
                        </span>
                      )}
                      {alert.resolvedAt && alert.resolvedBy && (
                        <span>
                          {t.modules.alerts.resolvedByLabel}: {alert.resolvedBy.fullName} ·{' '}
                          {formatDateTime(alert.resolvedAt)}
                        </span>
                      )}
                    </div>

                    {alert.resolutionNote && (
                      <p className="text-xs italic text-[var(--text-secondary)]">{alert.resolutionNote}</p>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-col gap-2 sm:flex-row lg:flex-col lg:items-end">
                    {alert.myAcknowledgement ? (
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--success-bg)] px-3 py-1.5 text-xs font-medium text-[var(--success-text)] ring-1 ring-emerald-200">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        {ackLabel(alert.myAcknowledgement.status)}
                      </span>
                    ) : null}

                    {alert.status === 'active' && (
                      <Button
                        variant={alert.myAcknowledgement ? 'secondary' : 'primary'}
                        size="sm"
                        onClick={() => {
                          setAckTarget(alert);
                          setAckStatus(alert.myAcknowledgement?.status ?? 'safe');
                          setAckNote(alert.myAcknowledgement?.note ?? '');
                        }}
                      >
                        {t.actions.acknowledge}
                      </Button>
                    )}

                    {alert.canViewCompliance && (
                      <Button variant="secondary" size="sm" onClick={() => openCompliance(alert)}>
                        <Users className="h-3.5 w-3.5" />
                        {t.modules.alerts.complianceTitle}
                      </Button>
                    )}

                    {alert.status === 'active' && alert.canResolve && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setResolveTarget(alert);
                          setResolutionNote('');
                        }}
                      >
                        {t.modules.alerts.resolveAlert}
                      </Button>
                    )}
                  </div>
                </div>

                {alert.canViewCompliance && alert.complianceSummary && (
                  <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-4">
                    <div>
                      <p className="text-[11px] font-medium text-[var(--text-muted)]">
                        {t.modules.alerts.targetedCount}
                      </p>
                      <p className="text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                        {alert.complianceSummary.totalTargeted}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium text-[var(--text-muted)]">
                        {t.modules.alerts.acknowledgedCount}
                      </p>
                      <p className="text-lg font-semibold text-[var(--success-text)] tabular-nums">
                        {alert.complianceSummary.acknowledgedTotal}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium text-[var(--text-muted)]">
                        {t.modules.alerts.pendingCount}
                      </p>
                      <p className="text-lg font-semibold text-[var(--warning-text)] tabular-nums">
                        {alert.complianceSummary.pendingCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium text-[var(--text-muted)]">
                        {t.modules.alerts.complianceRate}
                      </p>
                      <p className="text-lg font-semibold text-[var(--accent-text)] tabular-nums">
                        {alert.complianceSummary.complianceRate}%
                      </p>
                    </div>
                  </div>
                )}
              </article>
            );
          })}

          {pagination.totalPages > 1 && (
            <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <Pagination
                pagination={pagination}
                onPageChange={(nextPage) => setPage(nextPage)}
                disabled={loading}
              />
            </div>
          )}
        </div>
      )}

      {/* Broadcast Alert Modal */}
      <Modal
        open={createOpen}
        onClose={() => !creating && setCreateOpen(false)}
        title={t.modules.alerts.broadcastAlert}
        size="lg"
      >
        <form onSubmit={handleBroadcast} className="space-y-4">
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
                {t.modules.alerts.messageLabel} *
              </label>
              <textarea
                required
                minLength={5}
                maxLength={3000}
                rows={3}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-sm focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.alerts.messageTeLabel}
              </label>
              <textarea
                maxLength={4000}
                rows={3}
                value={messageTe}
                onChange={(e) => setMessageTe(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-sm focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.alerts.instructionsLabel}
              </label>
              <textarea
                maxLength={2000}
                rows={2}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-sm focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.alerts.instructionsTeLabel}
              </label>
              <textarea
                maxLength={2500}
                rows={2}
                value={instructionsTe}
                onChange={(e) => setInstructionsTe(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-sm focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                {t.modules.alerts.severityLabel}
              </label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as AlertSeverity)}
                className="h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              >
                <option value="critical">{t.modules.alerts.severityCritical}</option>
                <option value="high">{t.modules.alerts.severityHigh}</option>
                <option value="medium">{t.modules.alerts.severityMedium}</option>
                <option value="low">{t.modules.alerts.severityLow}</option>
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

          {isFaculty && (
            <p className="text-xs text-[var(--text-muted)]">{t.modules.alerts.departmentLockedHint}</p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setCreateOpen(false)}
              disabled={creating}
            >
              {t.actions.cancel}
            </Button>
            <Button type="submit" variant="danger" size="sm" loading={creating}>
              {t.modules.alerts.broadcastAlert}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Acknowledge Modal */}
      <Modal
        open={ackTarget !== null}
        onClose={() => !acking && setAckTarget(null)}
        title={t.actions.acknowledge}
        size="sm"
      >
        <form onSubmit={handleAcknowledgeSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              {t.modules.alerts.ackStatusLabel}
            </label>
            <select
              value={ackStatus}
              onChange={(e) => setAckStatus(e.target.value as AlertAckStatus)}
              className="h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
            >
              <option value="safe">{t.status.safe}</option>
              <option value="acknowledged">{t.status.acknowledged}</option>
              <option value="need_help">{t.status.needHelp}</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              {t.modules.alerts.ackNoteLabel}
            </label>
            <textarea
              maxLength={500}
              rows={3}
              value={ackNote}
              onChange={(e) => setAckNote(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-sm focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setAckTarget(null)}>
              {t.actions.cancel}
            </Button>
            <Button type="submit" variant="primary" size="sm" loading={acking}>
              {t.actions.save}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Resolve Modal */}
      <Modal
        open={resolveTarget !== null}
        onClose={() => !resolving && setResolveTarget(null)}
        title={t.modules.alerts.resolveAlert}
        size="sm"
      >
        <form onSubmit={handleResolveSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              {t.modules.alerts.resolutionNoteLabel}
            </label>
            <textarea
              maxLength={1000}
              rows={3}
              value={resolutionNote}
              onChange={(e) => setResolutionNote(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-sm focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setResolveTarget(null)}
            >
              {t.actions.cancel}
            </Button>
            <Button type="submit" variant="primary" size="sm" loading={resolving}>
              {t.actions.resolve}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Compliance Roster Modal */}
      <Modal
        open={complianceTarget !== null}
        onClose={() => setComplianceTarget(null)}
        title={t.modules.alerts.complianceTitle}
        description={complianceTarget ? localize(complianceTarget.title, complianceTarget.titleTe) : undefined}
        size="xl"
      >
        {complianceLoading ? (
          <p className="py-8 text-center text-sm text-[var(--text-muted)]">{t.status.loading}</p>
        ) : complianceError ? (
          <p className="rounded-lg bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger-text)]">{complianceError}</p>
        ) : complianceData ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-[var(--bg-surface-muted)] p-4 sm:grid-cols-4">
              <div>
                <p className="text-[11px] font-medium text-[var(--text-muted)]">{t.modules.alerts.targetedCount}</p>
                <p className="text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                  {complianceData.summary.totalTargeted}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-[var(--text-muted)]">{t.status.safe}</p>
                <p className="text-lg font-semibold text-[var(--success-text)] tabular-nums">
                  {complianceData.summary.safeCount}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-[var(--text-muted)]">{t.status.needHelp}</p>
                <p className="text-lg font-semibold text-[var(--danger-text)] tabular-nums">
                  {complianceData.summary.needHelpCount}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-[var(--text-muted)]">{t.modules.alerts.pendingCount}</p>
                <p className="text-lg font-semibold text-[var(--warning-text)] tabular-nums">
                  {complianceData.summary.pendingCount}
                </p>
              </div>
            </div>

            {complianceData.roster.length === 0 ? (
              <p className="py-6 text-center text-sm text-[var(--text-muted)]">
                {t.modules.alerts.noResponsesYet}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                <table className="min-w-full divide-y divide-[var(--border-subtle)] text-left text-xs">
                  <thead className="bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">{t.modules.alerts.responderNameHeader}</th>
                      <th className="px-4 py-2.5 font-medium">{t.modules.alerts.roleLabel}</th>
                      <th className="px-4 py-2.5 font-medium">{t.modules.alerts.departmentLabel}</th>
                      <th className="px-4 py-2.5 font-medium">{t.modules.alerts.ackStatusLabel}</th>
                      <th className="px-4 py-2.5 font-medium">{t.modules.alerts.acknowledgedAtHeader}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] bg-[var(--bg-surface)]">
                    {complianceData.roster.map((entry) => (
                      <tr key={entry.userId}>
                        <td className="px-4 py-2.5 font-medium text-[var(--text-primary)]">
                          <p>{entry.fullName}</p>
                          {entry.note && (
                            <p className="mt-0.5 text-[11px] font-normal text-[var(--text-muted)]">
                              {entry.note}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-[var(--text-secondary)]">{t.roles[entry.role]}</td>
                        <td className="px-4 py-2.5 text-[var(--text-secondary)]">
                          {entry.department ?? '—'}
                          {entry.graduationYear ? ` · ${entry.graduationYear}` : ''}
                        </td>
                        <td className="px-4 py-2.5 font-medium text-[var(--text-primary)]">
                          {ackLabel(entry.status)}
                        </td>
                        <td className="px-4 py-2.5 text-[var(--text-muted)] tabular-nums">
                          {formatDateTime(entry.acknowledgedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {complianceData.pagination.totalPages > 1 && complianceTarget && (
              <Pagination
                pagination={complianceData.pagination}
                onPageChange={(next) => {
                  setCompliancePage(next);
                  void loadCompliance(complianceTarget.id, next);
                }}
                disabled={complianceLoading}
              />
            )}
            <span className="sr-only">{compliancePage}</span>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
