import { ArrowRight } from 'lucide-react';

const LAYERS = [
  {
    name: 'Frontend Client',
    stack: 'React 19 · TypeScript · Vite · Tailwind CSS',
    path: 'src/',
    responsibilities: [
      'Typed REST client communicates exclusively with /api/*',
      'Zero database credentials, ORM imports, or Node built-ins',
      'Clean component, service, and DTO separation',
    ],
  },
  {
    name: 'REST API Backend',
    stack: 'Node.js · Express · TypeScript · Zod',
    path: 'server/',
    responsibilities: [
      'Routes, controllers, services, and middleware strictly layered',
      'Validated environment config and scoped CORS policy',
      'Centralized error handling with correlation request IDs',
    ],
  },
  {
    name: 'PostgreSQL Data Layer',
    stack: 'Cloud SQL for PostgreSQL · pg · Drizzle ORM',
    path: 'src/db/',
    responsibilities: [
      'Lazy connection pool using discrete SQL_* variables',
      'Relational tables with enums, foreign keys, check rules, and indexes',
      'Managed schema updates with no eager startup probes',
    ],
  },
];

const DIRECTORY_ENTRIES = [
  { path: 'server.ts', role: 'Express entrypoint, Vite middleware (dev) / dist (prod), graceful shutdown' },
  { path: 'server/app.ts', role: 'Express app factory with security headers, JSON limits, and API mounting' },
  { path: 'server/config/env.ts', role: 'Zod-validated server-only environment configuration' },
  { path: 'server/middleware/*', role: 'requestId, cors, validateRequest, and centralized errorHandler' },
  { path: 'server/routes/*', role: 'Modular Express routers mounted under /api' },
  { path: 'server/controllers/*', role: 'HTTP status orchestration decoupled from business logic' },
  { path: 'server/services/*', role: 'PostgreSQL health probe and live schema introspection service' },
  { path: 'src/db/schema.ts', role: 'Normalized CampusPulse relational schema definitions' },
  { path: 'src/db/index.ts', role: 'Lazy pg.Pool and Drizzle ORM instance' },
  { path: 'src/db/drizzle.config.ts', role: 'CLI schema push configuration using admin credentials' },
  { path: 'src/services/api.ts', role: 'Typed browser fetch client for Express REST endpoints' },
  { path: 'src/types/api.ts', role: 'Shared frontend response interfaces' },
];

export function ArchitectureMap() {
  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
          Architecture
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)]">
          Separated frontend, backend, and relational database layers designed for clean
          feature expansion during Dev Duel.
        </p>
      </section>

      {/* Request flow overview */}
      <section className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="grid divide-y divide-[var(--border-subtle)] lg:grid-cols-3 lg:divide-x lg:divide-y-0">
          {LAYERS.map((layer, index) => (
            <div key={layer.name} className="flex flex-col p-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">{layer.name}</h2>
                {index < LAYERS.length - 1 && (
                  <ArrowRight
                    className="hidden h-4 w-4 shrink-0 text-slate-300 lg:block"
                    aria-hidden="true"
                  />
                )}
              </div>
              <p className="mt-1 text-xs text-[var(--text-muted)]">{layer.stack}</p>
              <p className="mt-3 font-mono text-xs font-medium text-[var(--accent-text)]">{layer.path}</p>
              <ul className="mt-4 space-y-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                {layer.responsibilities.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-slate-400" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* Repository structure table */}
      <section className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="border-b border-[var(--border-subtle)] px-6 py-4">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">Project Structure</h2>
          <p className="text-xs text-[var(--text-muted)]">
            Clear separation of responsibilities across frontend, API, and database layers.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-xs font-medium text-[var(--text-muted)]">
                <th className="px-6 py-3">Path</th>
                <th className="px-6 py-3">Responsibility</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {DIRECTORY_ENTRIES.map((entry) => (
                <tr key={entry.path} className="hover:bg-[var(--bg-surface-hover)]">
                  <td className="px-6 py-3 font-mono text-xs font-medium text-[var(--text-primary)] whitespace-nowrap">
                    {entry.path}
                  </td>
                  <td className="px-6 py-3 text-xs text-[var(--text-secondary)]">{entry.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
