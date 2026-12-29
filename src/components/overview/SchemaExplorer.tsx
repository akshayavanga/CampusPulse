import { useState } from 'react';
import { AlertCircle, Database } from 'lucide-react';
import type { SchemaOverviewResponse } from '../../types/api.ts';

interface SchemaExplorerProps {
  schema: SchemaOverviewResponse | null;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}

export function SchemaExplorer({ schema, isLoading, error, onRetry }: SchemaExplorerProps) {
  const [selectedTableName, setSelectedTableName] = useState<string>('');

  const tables = schema?.tables ?? [];
  const activeTable =
    tables.find((t) => t.tableName === selectedTableName) ?? tables[0] ?? null;

  return (
    <div className="space-y-6">
      <section>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
          Database Schema
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)]">
          Live inspection of relational tables, constraints, and indexes queried from
          PostgreSQL <span className="font-mono text-xs">information_schema</span>.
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
              <p className="text-sm font-semibold text-[var(--danger-text)]">Schema unavailable</p>
              <p className="mt-0.5 text-sm text-[var(--danger-text)]">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex h-9 shrink-0 items-center justify-center rounded-md border border-[var(--danger-border)] bg-[var(--bg-surface)] px-3.5 text-sm font-medium text-[var(--danger-text)] hover:bg-red-100 whitespace-nowrap"
          >
            Retry
          </button>
        </div>
      )}

      {isLoading && !schema ? (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <div className="h-5 w-48 animate-pulse rounded bg-[var(--bg-surface-muted)]" />
          <div className="mt-4 space-y-3">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-10 w-full animate-pulse rounded bg-[var(--bg-surface-muted)]" />
            ))}
          </div>
        </div>
      ) : tables.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-16 text-center">
          <Database className="h-8 w-8 text-[var(--text-muted)]" />
          <h2 className="mt-3 text-base font-semibold text-[var(--text-primary)]">No tables found</h2>
          <p className="mt-1 max-w-md text-sm text-[var(--text-muted)]">
            No base tables were returned from the public schema. Push the schema migration to
            initialize CampusPulse tables.
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-5 inline-flex h-9 items-center rounded-md bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
          >
            Refresh schema
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Interactive table selector segmented bar */}
          <div
            className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--bg-surface-muted)] p-1"
            role="tablist"
            aria-label="Database tables"
          >
            {tables.map((table) => {
              const isSelected = activeTable?.tableName === table.tableName;
              return (
                <button
                  key={table.tableName}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setSelectedTableName(table.tableName)}
                  className={`rounded-md px-3.5 py-2 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                    isSelected
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {table.tableName}
                </button>
              );
            })}
          </div>

          {activeTable && (
            <section className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="flex flex-col gap-1 border-b border-[var(--border-subtle)] px-6 py-4 sm:flex-row sm:items-baseline sm:justify-between">
                <h2 className="font-mono text-base font-semibold text-[var(--text-primary)]">
                  {schema?.schema}.{activeTable.tableName}
                </h2>
                <p className="text-xs text-[var(--text-muted)] tabular-nums">
                  {activeTable.columns.length} columns
                  <span className="mx-1.5" aria-hidden="true">
                    ·
                  </span>
                  {activeTable.constraints.length} constraints
                  <span className="mx-1.5" aria-hidden="true">
                    ·
                  </span>
                  {activeTable.indexes.length} indexes
                </p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-xs font-medium text-[var(--text-muted)]">
                      <th className="px-6 py-3">Column</th>
                      <th className="px-6 py-3">Data Type</th>
                      <th className="px-6 py-3">Nullability</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {activeTable.columns.map((col) => (
                      <tr key={col.name} className="hover:bg-[var(--bg-surface-hover)]">
                        <td className="px-6 py-3 font-mono text-xs font-medium text-[var(--text-primary)]">
                          {col.name}
                        </td>
                        <td className="px-6 py-3 font-mono text-xs text-[var(--text-secondary)]">
                          {col.dataType}
                        </td>
                        <td className="px-6 py-3 text-xs text-[var(--text-secondary)]">
                          {col.isNullable ? 'Nullable' : 'Required'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] md:grid-cols-2 md:divide-x md:divide-y-0">
                <div className="px-6 py-4">
                  <h3 className="text-xs font-semibold text-[var(--text-primary)]">Constraints</h3>
                  <ul className="mt-2.5 space-y-1.5">
                    {activeTable.constraints.map((c) => (
                      <li
                        key={`${c.type}-${c.name}`}
                        className="flex flex-wrap items-baseline justify-between gap-2 text-xs"
                      >
                        <span className="font-mono text-[var(--text-primary)]">{c.name}</span>
                        <span className="text-[var(--text-muted)]">{c.type}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="px-6 py-4">
                  <h3 className="text-xs font-semibold text-[var(--text-primary)]">Indexes</h3>
                  <ul className="mt-2.5 space-y-1.5">
                    {activeTable.indexes.map((indexName) => (
                      <li key={indexName} className="font-mono text-xs text-[var(--text-secondary)]">
                        {indexName}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
