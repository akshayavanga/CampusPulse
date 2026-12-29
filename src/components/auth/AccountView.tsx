import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  KeyRound,
  LogOut,
  ShieldCheck,
  UserCircle,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { sanitizeInternalPath } from '../../hooks/useRouter.ts';
import {
  ApiClientError,
  fetchBootstrapStatus,
  testRoleScope,
} from '../../services/api.ts';
import type { BootstrapStatusResponse, UserRole } from '../../types/api.ts';
import { ROLE_LABELS, formatDateTime } from '../../utils/format.ts';
import { Button } from '../ui/Button.tsx';

function getDefaultDashboardPath(role: UserRole): string {
  switch (role) {
    case 'admin':
      return '/dashboard/admin';
    case 'faculty':
      return '/dashboard/faculty';
    case 'organizer':
      return '/dashboard/organizer';
    default:
      return '/dashboard/student';
  }
}

type AuthTab = 'login' | 'admin' | 'register' | 'bootstrap';

interface AccountViewProps {
  nextPath?: string | null;
  onNavigate: (to: string, options?: { replace?: boolean }) => void;
}

export function AccountView({ nextPath, onNavigate }: AccountViewProps) {
  const {
    token,
    user,
    sessionExpiresAt,
    isAuthenticated,
    login,
    register,
    bootstrapAdmin,
    logout,
    clearLocalSession,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<AuthTab>('login');
  const [bootstrapStatus, setBootstrapStatus] = useState<BootstrapStatusResponse | null>(null);

  // Shared form states
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [department, setDepartment] = useState('');
  const [graduationYear, setGraduationYear] = useState('');
  const [bootstrapKey, setBootstrapKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // RBAC check state
  const [accessResults, setAccessResults] = useState<
    Partial<Record<'student' | 'faculty' | 'admin', { status: number; ok: boolean; message: string }>>
  >({});
  const [testingScope, setTestingScope] = useState<string | null>(null);

  const loadBootstrapStatus = useCallback(async () => {
    try {
      const status = await fetchBootstrapStatus();
      setBootstrapStatus(status);
    } catch {
      setBootstrapStatus(null);
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      void loadBootstrapStatus();
    } else {
      setAccessResults({});
    }
  }, [isAuthenticated, loadBootstrapStatus]);

  const resetFormErrors = () => {
    setFormError(null);
    setFieldErrors({});
  };

  const handleTabChange = (tab: AuthTab) => {
    setActiveTab(tab);
    resetFormErrors();
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    resetFormErrors();
    setSubmitting(true);

    try {
      let signedInUser;
      if (activeTab === 'login') {
        signedInUser = await login({ email, password });
      } else if (activeTab === 'admin') {
        signedInUser = await login({ email, password }, { requireRole: 'admin' });
      } else if (activeTab === 'register') {
        signedInUser = await register({
          fullName,
          email,
          password,
          department,
          graduationYear,
        });
      } else {
        signedInUser = await bootstrapAdmin(
          {
            fullName,
            email,
            password,
            department,
          },
          bootstrapKey,
        );
        setBootstrapKey('');
      }
      setPassword('');
      const target = nextPath
        ? sanitizeInternalPath(nextPath, getDefaultDashboardPath(signedInUser.role))
        : getDefaultDashboardPath(signedInUser.role);
      onNavigate(target, { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFormError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setFormError('Something went wrong. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleScopeCheck = async (scope: 'student' | 'faculty' | 'admin') => {
    if (!token) return;
    setTestingScope(scope);
    try {
      const result = await testRoleScope(token, scope);
      if (result.status === 401) {
        clearLocalSession();
        return;
      }
      setAccessResults((prev) => ({ ...prev, [scope]: result }));
    } finally {
      setTestingScope(null);
    }
  };

  if (!isAuthenticated || !user) {
    const showBootstrapTab = bootstrapStatus && !bootstrapStatus.completed;
    const safeNext = nextPath ? sanitizeInternalPath(nextPath, '') : '';

    return (
      <div className="space-y-8">
        <section>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            Account &amp; Authentication
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)]">
            Sign in or register a student account backed by PostgreSQL sessions. Opaque
            session tokens are held strictly in memory and never stored in browser storage.
          </p>
          {safeNext && (
            <p className="mt-2 text-xs font-medium text-[var(--accent-text)]">
              Sign in to continue to <span className="font-mono">{safeNext}</span>.
            </p>
          )}
        </section>

        <div className="max-w-xl rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-sm)]">
          <div
            className="flex flex-wrap items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-1 sm:flex-nowrap"
            role="tablist"
            aria-label="Authentication mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'login'}
              onClick={() => handleTabChange('login')}
              className={`flex-1 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                activeTab === 'login'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'admin'}
              onClick={() => handleTabChange('admin')}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                activeTab === 'admin'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
              Administrator
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'register'}
              onClick={() => handleTabChange('register')}
              className={`flex-1 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                activeTab === 'register'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Register Student
            </button>
            {showBootstrapTab && (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'bootstrap'}
                onClick={() => handleTabChange('bootstrap')}
                className={`flex-1 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  activeTab === 'bootstrap'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Admin Setup
              </button>
            )}
          </div>

          {activeTab === 'admin' && (
            <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-[var(--info-border)] bg-[var(--accent-soft)] px-4 py-3 text-xs leading-relaxed text-[var(--accent-text)]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Sign in with an existing Administrator account to access the Administrator
                Dashboard. Public Administrator registration is disabled.
              </span>
            </div>
          )}

          {formError && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger-text)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {activeTab === 'bootstrap' && showBootstrapTab && !bootstrapStatus.keyConfigured && (
            <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 py-3 text-xs leading-relaxed text-[var(--warning-text)]">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                One-time admin bootstrap requires a strong{' '}
                <span className="font-mono font-medium">ADMIN_BOOTSTRAP_KEY</span> (at least
                32 characters) configured as a server-side secret.
              </span>
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4" noValidate>
            {(activeTab === 'register' || activeTab === 'bootstrap') && (
              <div>
                <label
                  htmlFor="auth-full-name"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Full name
                </label>
                <input
                  id="auth-full-name"
                  type="text"
                  autoComplete="name"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="mt-1.5 h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20"
                />
                {fieldErrors['fullName'] && (
                  <p className="mt-1 text-xs text-[var(--danger-text)]">{fieldErrors['fullName']}</p>
                )}
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-[var(--text-secondary)]">
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={activeTab === 'admin' || activeTab === 'bootstrap' ? 'admin@college.edu' : 'student@college.edu'}
                className="mt-1.5 h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20"
              />
              {fieldErrors['email'] && (
                <p className="mt-1 text-xs text-[var(--danger-text)]">{fieldErrors['email']}</p>
              )}
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-[var(--text-secondary)]">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                autoComplete={
                  activeTab === 'login' || activeTab === 'admin'
                    ? 'current-password'
                    : 'new-password'
                }
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  activeTab === 'login' || activeTab === 'admin'
                    ? 'Enter your password'
                    : 'Min 8 chars, include a letter and number/symbol'
                }
                className="mt-1.5 h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20"
              />
              {fieldErrors['password'] && (
                <p className="mt-1 text-xs text-[var(--danger-text)]">{fieldErrors['password']}</p>
              )}
            </div>

            {(activeTab === 'register' || activeTab === 'bootstrap') && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="auth-department"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Department (optional)
                  </label>
                  <input
                    id="auth-department"
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="Computer Science"
                    className="mt-1.5 h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20"
                  />
                  {fieldErrors['department'] && (
                    <p className="mt-1 text-xs text-[var(--danger-text)]">{fieldErrors['department']}</p>
                  )}
                </div>

                {activeTab === 'register' && (
                  <div>
                    <label
                      htmlFor="auth-grad-year"
                      className="block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      Graduation year (optional)
                    </label>
                    <input
                      id="auth-grad-year"
                      type="number"
                      min={1950}
                      max={2100}
                      value={graduationYear}
                      onChange={(e) => setGraduationYear(e.target.value)}
                      placeholder="2028"
                      className="mt-1.5 h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 font-mono text-sm text-[var(--text-primary)] tabular-nums placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20"
                    />
                    {fieldErrors['graduationYear'] && (
                      <p className="mt-1 text-xs text-[var(--danger-text)]">{fieldErrors['graduationYear']}</p>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'bootstrap' && (
              <div>
                <label
                  htmlFor="auth-bootstrap-key"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Server bootstrap key
                </label>
                <input
                  id="auth-bootstrap-key"
                  type="password"
                  autoComplete="off"
                  required
                  value={bootstrapKey}
                  onChange={(e) => setBootstrapKey(e.target.value)}
                  placeholder="Enter ADMIN_BOOTSTRAP_KEY"
                  className="mt-1.5 h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 font-mono text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20"
                />
              </div>
            )}

            <Button type="submit" loading={submitting} className="mt-2 w-full">
              {activeTab === 'login'
                ? 'Sign In'
                : activeTab === 'admin'
                  ? 'Sign In as Administrator'
                  : activeTab === 'register'
                    ? 'Create Student Account'
                    : 'Initialize First Admin'}
            </Button>
          </form>

          <p className="mt-4 text-xs leading-relaxed text-[var(--text-muted)]">
            {activeTab === 'register'
              ? 'Public registration always assigns the Student role.'
              : activeTab === 'admin'
                ? 'Uses PostgreSQL-backed session authentication. Administrator access is restricted to existing admin accounts.'
                : activeTab === 'bootstrap'
                  ? 'One-time setup permanently locks after the first administrator is created.'
                  : 'For Student, Faculty, Organizer, or Administrator accounts. In-memory session tokens clear on page refresh and revoke immediately on sign out.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <section className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            {user.fullName}
          </h1>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--text-secondary)]">
            <span className="font-mono text-xs">{user.email}</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-[var(--text-primary)]">{ROLE_LABELS[user.role]}</span>
            {user.department && (
              <>
                <span aria-hidden="true">·</span>
                <span>{user.department}</span>
              </>
            )}
            {user.graduationYear && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Class of {user.graduationYear}</span>
              </>
            )}
          </p>
          <p className="mt-1 font-mono text-xs text-[var(--text-muted)] tabular-nums">
            Session expires {formatDateTime(sessionExpiresAt)}
          </p>
        </div>

        <Button
          variant="secondary"
          onClick={() => void logout()}
          leftIcon={<LogOut className="h-4 w-4 text-[var(--text-muted)]" />}
        >
          Sign Out
        </Button>
      </section>

      {/* Focused Workspace Shortcuts */}
      <section
        className={`grid gap-4 sm:grid-cols-2 ${user.role === 'admin' ? 'lg:grid-cols-4' : ''}`}
      >
        <button
          type="button"
          onClick={() => onNavigate('/profile')}
          className="group flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-left shadow-[var(--shadow-sm)] transition-colors hover:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <div>
            <UserCircle className="h-5 w-5 text-[var(--accent-text)]" />
            <h2 className="mt-3 text-sm font-semibold text-[var(--text-primary)]">Profile</h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              Update your name, department, graduation year, bio, and interests.
            </p>
          </div>
          <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)]">
            Open profile
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('/security')}
          className="group flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-left shadow-[var(--shadow-sm)] transition-colors hover:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <div>
            <KeyRound className="h-5 w-5 text-[var(--accent-text)]" />
            <h2 className="mt-3 text-sm font-semibold text-[var(--text-primary)]">Password &amp; Sessions</h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              Change your password and review or revoke active sessions.
            </p>
          </div>
          <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)]">
            Manage security
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
          </span>
        </button>

        {user.role === 'admin' && (
          <>
            <button
              type="button"
              onClick={() => onNavigate('/admin/users')}
              className="group flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-left shadow-[var(--shadow-sm)] transition-colors hover:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <div>
                <Users className="h-5 w-5 text-[var(--accent-text)]" />
                <h2 className="mt-3 text-sm font-semibold text-[var(--text-primary)]">User Management</h2>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                  Search accounts, change roles, activate or deactivate users, and revoke sessions.
                </p>
              </div>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)]">
                Manage users
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/admin/audit-logs')}
              className="group flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-left shadow-[var(--shadow-sm)] transition-colors hover:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <div>
                <ClipboardList className="h-5 w-5 text-[var(--accent-text)]" />
                <h2 className="mt-3 text-sm font-semibold text-[var(--text-primary)]">Audit History</h2>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                  Inspect immutable authentication, profile, and admin events.
                </p>
              </div>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)]">
                View audit log
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </button>
          </>
        )}
      </section>

      {/* Role-based authorization check */}
      <section className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-sm)]">
        <div className="border-b border-[var(--border-subtle)] px-6 py-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[var(--accent-text)]" />
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Role-Based Authorization Check
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            Verify live server-side permissions enforced by{' '}
            <span className="font-mono">requireAuth</span> and{' '}
            <span className="font-mono">requireRole</span>.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-xs font-medium text-[var(--text-muted)]">
                <th className="px-6 py-3">Endpoint</th>
                <th className="px-6 py-3">Allowed Roles</th>
                <th className="px-6 py-3">Last Result</th>
                <th className="px-6 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {(
                [
                  {
                    scope: 'student' as const,
                    endpoint: 'GET /api/access/student',
                    allowed: 'Student · Organizer · Faculty · Admin',
                  },
                  {
                    scope: 'faculty' as const,
                    endpoint: 'GET /api/access/faculty',
                    allowed: 'Faculty · Admin',
                  },
                  {
                    scope: 'admin' as const,
                    endpoint: 'GET /api/access/admin',
                    allowed: 'Admin',
                  },
                ] as const
              ).map((item) => {
                const res = accessResults[item.scope];
                return (
                  <tr key={item.scope} className="hover:bg-[var(--bg-surface-hover)]">
                    <td className="px-6 py-3.5 font-mono text-xs font-medium text-[var(--text-primary)]">
                      {item.endpoint}
                    </td>
                    <td className="px-6 py-3.5 text-xs text-[var(--text-secondary)]">{item.allowed}</td>
                    <td className="px-6 py-3.5 text-xs">
                      {res ? (
                        <span
                          className={`inline-flex items-center gap-1.5 font-medium ${
                            res.ok ? 'text-[var(--success-text)]' : 'text-[var(--danger-text)]'
                          }`}
                        >
                          {res.ok ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          ) : (
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span className="font-mono tabular-nums">{res.status}</span>
                          <span>{res.message}</span>
                        </span>
                      ) : (
                        <span className="text-[var(--text-muted)]">Not tested</span>
                      )}
                    </td>
                    <td className="px-6 py-3.5 text-right">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={testingScope === item.scope}
                        onClick={() => void handleScopeCheck(item.scope)}
                      >
                        {testingScope === item.scope ? 'Testing…' : 'Test access'}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
