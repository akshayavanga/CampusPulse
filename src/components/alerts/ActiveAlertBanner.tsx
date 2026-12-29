import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useI18n } from '../../i18n/I18nContext.tsx';
import { acknowledgeEmergencyAlert } from '../../services/api.ts';
import type { AlertSeverity, EmergencyAlertItem } from '../../types/api.ts';
import { useToast } from '../ui/ToastProvider.tsx';

interface ActiveAlertBannerProps {
  alerts: EmergencyAlertItem[];
  totalActive: number;
  currentPath: string;
  onNavigate: (to: string) => void;
  onUpdated: () => Promise<void>;
}

const BANNER_STYLES: Record<AlertSeverity, string> = {
  critical: 'bg-[var(--danger-bg)] border-[var(--danger-border)] text-[var(--danger-text)]',
  high: 'bg-[var(--warning-bg)] border-[var(--warning-border)] text-[var(--warning-text)]',
  medium: 'bg-[var(--accent-soft)] border-[var(--info-border)] text-[var(--accent-text)]',
  low: 'bg-[var(--bg-surface-muted)] border-[var(--border-subtle)] text-[var(--text-primary)]',
};

const SEVERITY_LABEL_STYLE: Record<AlertSeverity, string> = {
  critical: 'text-[var(--danger-text)]',
  high: 'text-[var(--warning-text)]',
  medium: 'text-[var(--accent-text)]',
  low: 'text-[var(--text-secondary)]',
};

export function ActiveAlertBanner({
  alerts,
  totalActive,
  currentPath,
  onNavigate,
  onUpdated,
}: ActiveAlertBannerProps) {
  const { token } = useAuth();
  const { t, localize } = useI18n();
  const { showToast } = useToast();
  const [acknowledgingId, setAcknowledgingId] = useState<number | null>(null);

  if (alerts.length === 0 || currentPath === '/alerts') return null;

  const primary = alerts[0];
  const severityLabels: Record<AlertSeverity, string> = {
    low: t.modules.alerts.severityLow,
    medium: t.modules.alerts.severityMedium,
    high: t.modules.alerts.severityHigh,
    critical: t.modules.alerts.severityCritical,
  };

  const handleQuickAck = async () => {
    if (!token || primary.myAcknowledgement) return;
    setAcknowledgingId(primary.id);
    try {
      await acknowledgeEmergencyAlert(token, primary.id, { status: 'acknowledged' });
      showToast(t.modules.alerts.ackSuccess, 'success');
      await onUpdated();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setAcknowledgingId(null);
    }
  };

  return (
    <div
      role="alert"
      aria-live="assertive"
      className={`border-b px-4 py-3 sm:px-8 ${BANNER_STYLES[primary.severity]}`}
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <AlertTriangle
            className={`mt-0.5 h-5 w-5 shrink-0 ${SEVERITY_LABEL_STYLE[primary.severity]}`}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-semibold">
              <span className={SEVERITY_LABEL_STYLE[primary.severity]}>
                {t.modules.alerts.bannerLabel} · {severityLabels[primary.severity]}
              </span>
              <span className="text-[var(--text-muted)] font-medium">
                {primary.targetDepartment ?? t.modules.alerts.campusWide}
              </span>
              {totalActive > 1 && (
                <span className="text-[var(--text-secondary)] font-medium tabular-nums">
                  (+{totalActive - 1})
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-sm font-semibold">
              {localize(primary.title, primary.titleTe)}
            </p>
            <p className="line-clamp-1 text-xs opacity-90">
              {localize(primary.message, primary.messageTe)}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {primary.myAcknowledgement ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-surface)]/80 px-2.5 py-1.5 text-xs font-medium text-[var(--success-text)]">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t.status.acknowledged}
            </span>
          ) : (
            <button
              type="button"
              disabled={acknowledgingId === primary.id}
              onClick={() => void handleQuickAck()}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] shadow-sm ring-1 ring-[var(--border-subtle)] transition-colors hover:bg-[var(--bg-surface-muted)] disabled:opacity-60"
            >
              {acknowledgingId === primary.id ? t.status.loading : t.actions.acknowledge}
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('/alerts')}
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
          >
            {t.modules.alerts.viewAllAlerts}
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
