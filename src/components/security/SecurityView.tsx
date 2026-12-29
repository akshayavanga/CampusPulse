import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  LogOut,
  MonitorSmartphone,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  ApiClientError,
  changeOwnPassword,
  fetchActiveSessions,
  revokeOtherSessions,
  revokeSessionById,
} from '../../services/api.ts';
import type { ActiveSessionInfo } from '../../types/api.ts';
import { formatDateTime, parseUserAgentLabel } from '../../utils/format.ts';
import { Button } from '../ui/Button.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { InputField } from '../ui/FormField.tsx';
import { useToast } from '../ui/ToastProvider.tsx';

export function SecurityView() {
  const { token, logout, clearLocalSession } = useAuth();
  const { showToast } = useToast();

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [revokeOthersOnChange, setRevokeOthersOnChange] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Sessions state
  const [sessions, setSessions] = useState<ActiveSessionInfo[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [pendingRevokeId, setPendingRevokeId] = useState<number | null>(null);
  const [revokingSingle, setRevokingSingle] = useState(false);
  const [confirmRevokeOthersOpen, setConfirmRevokeOthersOpen] = useState(false);
  const [revokingOthers, setRevokingOthers] = useState(false);

  const loadSessions = useCallback(async () => {
    if (!token) return;
    setSessionsLoading(true);
    setSessionsError(null);
    try {
      const rows = await fetchActiveSessions(token);
      setSessions(rows);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearLocalSession();
        return;
      }
      setSessionsError(err instanceof Error ? err.message : 'Unable to load active sessions.');
    } finally {
      setSessionsLoading(false);
    }
  }, [token, clearLocalSession]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const otherSessionsCount = sessions.filter((s) => !s.isCurrent).length;

  const handlePasswordSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!token) return;

    setPasswordError(null);
    setPasswordSuccess(null);

    const errors: Record<string, string> = {};
    if (!currentPassword) {
      errors['currentPassword'] = 'Enter your current password.';
    } else if (currentPassword.length > 128) {
      errors['currentPassword'] = 'Password must be at most 128 characters long.';
    }
    if (newPassword.length < 8) {
      errors['newPassword'] = 'New password must be at least 8 characters long.';
    } else if (newPassword.length > 128) {
      errors['newPassword'] = 'Password must be at most 128 characters long.';
    } else if (!/[A-Za-z]/.test(newPassword) || !/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(newPassword)) {
      errors['newPassword'] = 'Include at least one letter and one number or symbol.';
    } else if (newPassword === currentPassword) {
      errors['newPassword'] = 'New password must be different from your current password.';
    }
    if (confirmPassword !== newPassword) {
      errors['confirmPassword'] = 'Passwords do not match.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setPasswordError('Please fix the highlighted fields.');
      return;
    }

    setChangingPassword(true);
    setFieldErrors({});
    try {
      const result = await changeOwnPassword(token, {
        currentPassword,
        newPassword,
        revokeOtherSessions: revokeOthersOnChange,
      });

      const summary =
        result.revokedOtherSessionsCount > 0
          ? `Password updated. ${result.revokedOtherSessionsCount} other session${
              result.revokedOtherSessionsCount === 1 ? '' : 's'
            } revoked. Your current session remains active.`
          : 'Password updated. Your current session remains active.';

      setPasswordSuccess(summary);
      showToast(summary, 'success');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setRevokeOthersOnChange(false);
      if (result.revokedOtherSessionsCount > 0) {
        await loadSessions();
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 401 && err.code !== 'INVALID_CURRENT_PASSWORD') {
          clearLocalSession();
          return;
        }
        setPasswordError(err.message);
        setFieldErrors(err.fieldErrors);
        showToast(err.message, 'error');
      } else {
        const msg = 'Unable to change password. Please try again.';
        setPasswordError(msg);
        showToast(msg, 'error');
      }
    } finally {
      setChangingPassword(false);
    }
  };

  const handleConfirmRevokeSingle = async () => {
    if (!token || pendingRevokeId === null) return;
    setRevokingSingle(true);
    setSessionsError(null);
    try {
      await revokeSessionById(token, pendingRevokeId);
      setSessions((prev) => prev.filter((item) => item.id !== pendingRevokeId));
      showToast(`Session #${pendingRevokeId} revoked.`, 'success');
      setPendingRevokeId(null);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearLocalSession();
        return;
      }
      const msg = err instanceof Error ? err.message : 'Unable to revoke session.';
      setSessionsError(msg);
      showToast(msg, 'error');
    } finally {
      setRevokingSingle(false);
    }
  };

  const handleConfirmRevokeOthers = async () => {
    if (!token) return;
    setRevokingOthers(true);
    setSessionsError(null);
    try {
      const result = await revokeOtherSessions(token);
      await loadSessions();
      setConfirmRevokeOthersOpen(false);
      const msg =
        result.revokedCount > 0
          ? `Revoked ${result.revokedCount} other active session${
              result.revokedCount === 1 ? '' : 's'
            }. Your current session remains active.`
          : 'No other active sessions were found.';
      showToast(msg, 'success');
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearLocalSession();
        return;
      }
      const msg = err instanceof Error ? err.message : 'Unable to revoke other sessions.';
      setSessionsError(msg);
      showToast(msg, 'error');
    } finally {
      setRevokingOthers(false);
    }
  };

  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
          Password &amp; Sessions
        </h1>
        <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
          Update your password and manage devices signed in to your CampusPulse account.
        </p>
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Change Password */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-5">
          <div className="border-b border-[var(--border-subtle)] px-6 py-4">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[var(--accent-text)]" />
              <h2 className="text-base font-semibold text-[var(--text-primary)]">Change Password</h2>
            </div>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Your current session remains active after updating your password.
            </p>
          </div>

          <form onSubmit={(e) => void handlePasswordSubmit(e)} className="space-y-4 p-6" noValidate>
            {passwordError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger-text)]" />
                <span>{passwordError}</span>
              </div>
            )}

            {passwordSuccess && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-3 text-xs text-emerald-800"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success-text)]" />
                <span>{passwordSuccess}</span>
              </div>
            )}

            <InputField
              id="sec-current-password"
              label="Current password"
              type="password"
              autoComplete="current-password"
              required
              maxLength={128}
              value={currentPassword}
              onChange={(e) => {
                setCurrentPassword(e.target.value);
                setPasswordSuccess(null);
              }}
              error={fieldErrors['currentPassword']}
            />

            <InputField
              id="sec-new-password"
              label="New password"
              type="password"
              autoComplete="new-password"
              required
              maxLength={128}
              placeholder="Min 8 chars (max 128), letter + number or symbol"
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                setPasswordSuccess(null);
              }}
              error={fieldErrors['newPassword']}
            />

            <InputField
              id="sec-confirm-password"
              label="Confirm new password"
              type="password"
              autoComplete="new-password"
              required
              maxLength={128}
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                setPasswordSuccess(null);
              }}
              error={fieldErrors['confirmPassword']}
            />

            <label className="flex items-start gap-2.5 pt-1 text-xs leading-relaxed text-[var(--text-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={revokeOthersOnChange}
                onChange={(e) => setRevokeOthersOnChange(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-[var(--border-strong)] text-[var(--accent-text)] focus:ring-indigo-600"
              />
              <span>
                Also revoke all other active sessions. This browser stays signed in.
              </span>
            </label>

            <div className="pt-2">
              <Button type="submit" loading={changingPassword} className="w-full">
                Update Password
              </Button>
            </div>
          </form>
        </section>

        {/* Active Sessions */}
        <section className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-7 lg:self-start">
          <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">Active Sessions</h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Server-side sessions stored as SHA-256 digests in PostgreSQL.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void loadSessions()}
                disabled={sessionsLoading}
                leftIcon={<RefreshCw className={`h-3.5 w-3.5 ${sessionsLoading ? 'animate-spin' : ''}`} />}
              >
                Refresh
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={otherSessionsCount === 0 || revokingOthers}
                onClick={() => setConfirmRevokeOthersOpen(true)}
              >
                Revoke Others{otherSessionsCount > 0 ? ` (${otherSessionsCount})` : ''}
              </Button>
            </div>
          </div>

          {sessionsError && (
            <div
              role="alert"
              className="flex items-start gap-2 border-b border-[var(--danger-border)] bg-[var(--danger-bg)] px-6 py-3 text-xs text-[var(--danger-text)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger-text)]" />
              <span>{sessionsError}</span>
            </div>
          )}

          {sessionsLoading && sessions.length === 0 ? (
            <div className="space-y-3 p-6" aria-busy="true">
              <div className="h-10 animate-pulse rounded-md bg-[var(--bg-surface-muted)]" />
              <div className="h-10 animate-pulse rounded-md bg-[var(--bg-surface-muted)]" />
            </div>
          ) : sessions.length === 0 ? (
            <EmptyState
              icon={<MonitorSmartphone className="h-5 w-5" />}
              title="No active sessions"
              description="Active PostgreSQL sessions associated with your account will appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-xs font-medium text-[var(--text-muted)]">
                    <th className="px-6 py-3">Device &amp; Session</th>
                    <th className="px-6 py-3">Last Active</th>
                    <th className="px-6 py-3">Expires</th>
                    <th className="px-6 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {sessions.map((item) => (
                    <tr key={item.id} className="hover:bg-[var(--bg-surface-hover)]">
                      <td className="px-6 py-3.5 text-xs">
                        <p className="font-medium text-[var(--text-primary)]">
                          {parseUserAgentLabel(item.userAgent)}
                          {item.isCurrent ? (
                            <span className="ml-2 text-[var(--accent-text)]">Current session</span>
                          ) : null}
                        </p>
                        <p className="mt-0.5 font-mono text-[var(--text-muted)] tabular-nums">
                          Session #{item.id}
                        </p>
                      </td>
                      <td className="px-6 py-3.5 font-mono text-xs text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                        {formatDateTime(item.lastSeenAt)}
                      </td>
                      <td className="px-6 py-3.5 font-mono text-xs text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                        {formatDateTime(item.expiresAt)}
                      </td>
                      <td className="px-6 py-3.5 text-right">
                        {item.isCurrent ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void logout()}
                            leftIcon={<LogOut className="h-3.5 w-3.5" />}
                          >
                            Sign Out
                          </Button>
                        ) : (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setPendingRevokeId(item.id)}
                            leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                          >
                            Revoke
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={pendingRevokeId !== null}
        onClose={() => setPendingRevokeId(null)}
        onConfirm={() => void handleConfirmRevokeSingle()}
        title="Revoke session?"
        description={`Session #${pendingRevokeId ?? ''} will be immediately invalidated and signed out. Your current session will stay active.`}
        confirmLabel="Revoke Session"
        tone="danger"
        loading={revokingSingle}
      />

      <ConfirmDialog
        open={confirmRevokeOthersOpen}
        onClose={() => setConfirmRevokeOthersOpen(false)}
        onConfirm={() => void handleConfirmRevokeOthers()}
        title="Revoke all other sessions?"
        description={`This will immediately sign out ${otherSessionsCount} other active session${
          otherSessionsCount === 1 ? '' : 's'
        }. Your current browser session will remain active.`}
        confirmLabel="Revoke Other Sessions"
        tone="danger"
        loading={revokingOthers}
      />
    </div>
  );
}
