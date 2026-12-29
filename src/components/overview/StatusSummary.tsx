import { AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import type { HealthCheckResponse, SchemaOverviewResponse } from '../../types/api.ts';

interface StatusSummaryProps {
  health: HealthCheckResponse | null;
  schema: SchemaOverviewResponse | null;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}

const formatUptime = (seconds: number): string => {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  if (mins < 60) return `${mins}m ${rem}s`;
  const hours = Math.floor(mins / 60);
  return `${hours}h ${mins % 60}m`;
};

const formatTimestamp = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
};

export function StatusSummary({
  health,
  schema,
  isLoading,
  error,
  onRetry,
}: StatusSummaryProps) {
  const dbConnected = health?.database.status === 'connected';
  const apiHealthy = health?.api.status === 'ok';

  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
          Technical Foundation
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
          Frontend communicates directly with the Express.js REST API, which executes live
          health checks and schema introspection against Cloud SQL for PostgreSQL.
        </p>
      </section>

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--danger-text)]" />
            <div>
              <p className="text-sm font-semibold text-[var(--danger-text)]">Health check request failed</p>
              <p className="mt-0.5 text-sm text-[var(--danger-text)]">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex h-9 shrink-0 items-center justify-center rounded-md border border-[var(--danger-border)] bg-[var(--bg-surface)] px-3.5 text-sm font-medium text-[var(--danger-text)] hover:bg-red-100 whitespace-nowrap"
          >
            Retry check
          </button>
        </div>
      )}

      {/* Horizontal status verification strip — single level, hairline dividers */}
      <section className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="grid divide-y divide-[var(--border-subtle)] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4">
          <div className="p-6 sm:border-r sm:border-[var(--border-subtle)]">
            <p className="text-xs font-medium text-[var(--text-muted)]">REST API</p>
            {isLoading && !health ? (
              <div className="mt-2 h-7 w-24 animate-pulse rounded bg-[var(--bg-surface-muted)]" />
            ) : (
              <div className="mt-2 flex items-center gap-2">
                {apiHealthy ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--success-text)]" />
                ) : (
                  <AlertCircle className="h-5 w-5 shrink-0 text-[var(--danger-text)]" />
                )}
                <span className="text-lg font-semibold text-[var(--text-primary)]">
                  {apiHealthy ? 'Healthy' : 'Unreachable'}
                </span>
              </div>
            )}
            <p className="mt-1.5 font-mono text-xs text-[var(--text-muted)]">
              {health ? `GET /api/health · ${health.api.nodeVersion}` : 'GET /api/health'}
            </p>
          </div>

          <div className="p-6 lg:border-r lg:border-[var(--border-subtle)]">
            <p className="text-xs font-medium text-[var(--text-muted)]">PostgreSQL</p>
            {isLoading && !health ? (
              <div className="mt-2 h-7 w-28 animate-pulse rounded bg-[var(--bg-surface-muted)]" />
            ) : (
              <div className="mt-2 flex items-center gap-2">
                {dbConnected ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--success-text)]" />
                ) : (
                  <AlertCircle className="h-5 w-5 shrink-0 text-amber-600" />
                )}
                <span className="text-lg font-semibold text-[var(--text-primary)]">
                  {dbConnected
                    ? 'Connected'
                    : health?.database.status === 'unconfigured'
                      ? 'Unconfigured'
                      : 'Error'}
                </span>
              </div>
            )}
            <p className="mt-1.5 font-mono text-xs text-[var(--text-muted)] truncate">
              {health?.database.databaseName ?? 'Cloud SQL PostgreSQL'}
            </p>
          </div>

          <div className="p-6 sm:border-t sm:border-r sm:border-[var(--border-subtle)] lg:border-t-0">
            <p className="text-xs font-medium text-[var(--text-muted)]">Query Latency</p>
            {isLoading && !health ? (
              <div className="mt-2 h-7 w-20 animate-pulse rounded bg-[var(--bg-surface-muted)]" />
            ) : (
              <p className="mt-2 font-mono text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                {health?.database.latencyMs !== null && health?.database.latencyMs !== undefined
                  ? `${health.database.latencyMs.toFixed(2)} ms`
                  : '—'}
              </p>
            )}
            <p className="mt-1.5 font-mono text-xs text-[var(--text-muted)]">Live SELECT 1 probe</p>
          </div>

          <div className="p-6 sm:border-t sm:border-[var(--border-subtle)] lg:border-t-0">
            <p className="text-xs font-medium text-[var(--text-muted)]">Schema Tables</p>
            {isLoading && !schema ? (
              <div className="mt-2 h-7 w-16 animate-pulse rounded bg-[var(--bg-surface-muted)]" />
            ) : (
              <p className="mt-2 font-mono text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                {schema ? schema.tableCount : '—'}
              </p>
            )}
            <p className="mt-1.5 font-mono text-xs text-[var(--text-muted)]">
              {schema ? `${schema.schema} schema` : 'Awaiting inspection'}
            </p>
          </div>
        </div>
      </section>

      {/* Endpoint verification table */}
      <section className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="flex flex-col gap-1 border-b border-[var(--border-subtle)] px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">Verified Endpoints</h2>
            <p className="text-xs text-[var(--text-muted)]">
              Live responses fetched from the independent Express backend.
            </p>
          </div>
          {health?.api.timestamp && (
            <p className="inline-flex items-center gap-1.5 font-mono text-xs text-[var(--text-muted)] tabular-nums">
              <Clock className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              Last checked {formatTimestamp(health.api.timestamp)}
            </p>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-xs font-medium text-[var(--text-muted)]">
                <th className="px-6 py-3">Endpoint</th>
                <th className="px-6 py-3">Purpose</th>
                <th className="px-6 py-3">State</th>
                <th className="px-6 py-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              <tr className="hover:bg-[var(--bg-surface-hover)]">
                <td className="px-6 py-3.5 font-mono text-xs font-medium text-[var(--text-primary)]">
                  GET /api/health
                </td>
                <td className="px-6 py-3.5 text-[var(--text-secondary)]">API runtime and database readiness</td>
                <td className="px-6 py-3.5 font-medium text-[var(--text-primary)]">
                  {health ? (health.status === 'ok' ? '200 OK' : '503 Degraded') : 'Pending'}
                </td>
                <td className="px-6 py-3.5 text-right font-mono text-xs text-[var(--text-muted)] tabular-nums">
                  {health ? `Uptime ${formatUptime(health.api.uptimeSeconds)}` : '—'}
                </td>
              </tr>
              <tr className="hover:bg-[var(--bg-surface-hover)]">
                <td className="px-6 py-3.5 font-mono text-xs font-medium text-[var(--text-primary)]">
                  GET /api/health/db
                </td>
                <td className="px-6 py-3.5 text-[var(--text-secondary)]">Direct PostgreSQL connectivity probe</td>
                <td className="px-6 py-3.5 font-medium text-[var(--text-primary)]">
                  {health
                    ? dbConnected
                      ? 'Connected'
                      : health.database.status === 'unconfigured'
                        ? 'Unconfigured'
                        : 'Error'
                    : 'Pending'}
                </td>
                <td className="px-6 py-3.5 text-right font-mono text-xs text-[var(--text-muted)]">
                  {health?.database.serverVersion ?? health?.database.error ?? '—'}
                </td>
              </tr>
              <tr className="hover:bg-[var(--bg-surface-hover)]">
                <td className="px-6 py-3.5 font-mono text-xs font-medium text-[var(--text-primary)]">
                  GET /api/health/schema
                </td>
                <td className="px-6 py-3.5 text-[var(--text-secondary)]">
                  Live introspection of public schema tables
                </td>
                <td className="px-6 py-3.5 font-medium text-[var(--text-primary)]">
                  {schema ? 'Verified' : error ? 'Unavailable' : 'Pending'}
                </td>
                <td className="px-6 py-3.5 text-right font-mono text-xs text-[var(--text-muted)] tabular-nums">
                  {schema ? `${schema.tableCount} tables` : '—'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Runtime summary details */}
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-5">
        <h2 className="text-base font-semibold text-[var(--text-primary)]">Environment & Security Safeguards</h2>
        <div className="mt-4 grid gap-4 text-sm text-[var(--text-secondary)] sm:grid-cols-3">
          <div>
            <p className="font-medium text-[var(--text-primary)]">Server-only credentials</p>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              PostgreSQL host, user, and password variables stay strictly inside the Node.js
              process and are never prefixed with <span className="font-mono">VITE_</span>.
            </p>
          </div>
          <div>
            <p className="font-medium text-[var(--text-primary)]">Scoped CORS & headers</p>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              Express enforces explicit origin checks, correlation IDs, body size limits, and
              sanitized error responses.
            </p>
          </div>
          <div>
            <p className="font-medium text-[var(--text-primary)]">No BaaS lock-in</p>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              Zero Firebase, Firestore, or Supabase dependencies. Standard PostgreSQL tables
              ready for custom REST APIs and auth.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
