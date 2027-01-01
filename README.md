# CampusPulse

**CampusPulse** is a full-stack college community, communication, and campus management platform built with React, TypeScript, Express.js, Drizzle ORM, and PostgreSQL.

It provides role-scoped dashboards, announcements, time-bound smart notices, emergency alerts with acknowledgement tracking, notification history, bilingual English/Telugu (`EN` / `తెలుగు`) UI support, light/dark/system themes, immutable audit logging, and PostgreSQL-backed session authentication.
## Live Demo

https://campuspulse-lsgr.onrender.com

## Team Strawhats

- Vanga Akshaya
- Mareedu Yashaswin Gandhi

**Hackathon:** DEV DUEL (Elan & nVision × Lambda, IIT Hyderabad)  
**Theme:** *Beyond the Group Chat — replacing the campus workflows that run on WhatsApp groups and Google Forms*

---

## Key Features

- **Role-Based Dashboards:** Dedicated home views for **Student**, **Organizer**, **Faculty**, and **Administrator** accounts.
- **Announcements:** Department- and graduation-year-targeted campus announcements with pinning, scheduling (`publishedAt`), read tracking, EN/TE fields, search/filtering, and archiving.
- **Smart Notices:** Time-bound notices with priority levels, targeting (department, graduation year, role), expiry handling, pinning, optional acknowledgement tracking, and archiving.
- **Emergency Alerts:** Severity-ranked safety broadcasts (`low`, `medium`, `high`, `critical`), global active alert banner, acknowledgement status (`acknowledged`, `safe`, `need_help`), resolution workflow, and department compliance tracking.
- **Notification History & Archives:** Per-user notification inbox with unread counters, read/mark-all-read, archive/restore, and visibility-aware 20-second polling with bounded backoff.
- **Account, Profile & Session Security:** Registration, credential login, password change, active session listing, single-session and other-sessions revocation, and one-time administrator bootstrap (`ADMIN_BOOTSTRAP_KEY`).
- **Administration & Governance:** User management (search, role updates, activation/deactivation, session revocation) and append-only audit log inspection.
- **Bilingual & Themeable UI:** Full English (`EN`) and Telugu (`తెలుగు`) localization with `Plus Jakarta Sans` + `Noto Sans Telugu`, plus persistent **Light / Dark / System** theming (`localStorage['campuspulse_theme']`) and responsive desktop/tablet/mobile navigation.
- **Foundation Diagnostics:** Public `/overview`, `/schema`, and `/architecture` pages for live API health and PostgreSQL schema inspection.

---

## User Roles

| Role | Access & Capabilities |
|---|---|
| **Student** | Student Dashboard, scoped Announcements, Smart Notices, Emergency Alerts (acknowledge), Notifications, Profile, Password & Sessions. |
| **Organizer** | Organizer Dashboard (managed communities, events, registrations & capacity summaries), Student Dashboard, plus scoped communications, Profile, and Security. |
| **Faculty** | Faculty Dashboard (department-scoped summaries & compliance), publish/manage department-scoped Announcements, Smart Notices, and Emergency Alerts, plus Notifications, Profile, and Security. |
| **Administrator** | Campus-wide Administrator Dashboard, access to all role dashboards, User Management (`/admin/users`), immutable Audit History (`/admin/audit-logs`), and full communication management. |

> Public registration always assigns the **Student** role. Public Administrator registration is disabled; the first administrator is initialized once via the server-side `ADMIN_BOOTSTRAP_KEY`.

---

## Technology Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS 4 (`@tailwindcss/vite`), Lucide React
- **Backend:** Node.js, Express 4, Zod 4, Multer, CORS, `dotenv`, `tsx`
- **Database & ORM:** PostgreSQL (verified with PostgreSQL 18), `pg`, Drizzle ORM (`drizzle-orm`), Drizzle Kit (`drizzle-kit`)
- **Fonts:** `Plus Jakarta Sans`, `Noto Sans Telugu`, `IBM Plex Mono`

---

## Prerequisites

- **Node.js** (tested with `v24.20.0`)
- **npm** (tested with `11.19.0`; `bun.lock` is also present if using Bun)
- **PostgreSQL** (tested with **PostgreSQL 18.7**; `psql` CLI for applying SQL migrations)

---

## Installation

```bash
git clone <your-repo-url>
cd campuspulse
npm install
```

> **Note:** Use standard `npm install` (no `--force` or `--legacy-peer-deps`). Root `esbuild` is pinned to `^0.28.0` for compatibility with Vite 8 and `tsx`, while `drizzle-kit` keeps its own nested `esbuild` version.

---

## Environment Configuration

Copy the included template and populate it with your local values:

```bash
cp .env.example .env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Variables defined in `.env.example`:

| Variable | Required | Description |
|---|---|---|
| `NODE_ENV` | Yes | Runtime mode (`development`, `production`, or `test`). |
| `PORT` | Yes | HTTP port for the Express server (default: `3000`). |
| `CORS_ORIGIN` | Optional | Comma-separated allowed origins for production/custom origins. |
| `APP_URL` | Optional | Public application URL if deployed behind a host environment. |
| `SQL_HOST` | Yes | PostgreSQL hostname (e.g., `127.0.0.1`). |
| `SQL_PORT` | Optional | PostgreSQL port (supported by `src/db/index.ts`; defaults to `5432` when omitted). |
| `SQL_DB_NAME` | Yes | Target PostgreSQL database name (e.g., `campuspulse_dev`). |
| `SQL_USER` | Yes | Least-privilege runtime PostgreSQL role (e.g., `ai_studio_app_user`). |
| `SQL_PASSWORD` | Yes | Password for `SQL_USER`. |
| `SQL_ADMIN_USER` | For migrations / `drizzle-kit` | Database owner/migration role (e.g., `ai_studio_migrator`). |
| `SQL_ADMIN_PASSWORD` | For migrations / `drizzle-kit` | Password for `SQL_ADMIN_USER`. |
| `ADMIN_BOOTSTRAP_KEY` | For first-admin setup | Server-only random secret (`>= 32` chars). Locks permanently after the first admin is created. |
| `SESSION_TTL_HOURS` | Optional | Session lifetime in hours (`1`–`720`, default: `24`). |
| `GEMINI_API_KEY` | Optional | Server-side AI integration key (if used). |

> **Never prefix database credentials or secrets with `VITE_`.** All secrets stay strictly inside the Node.js server process.

---

## PostgreSQL Database Setup

Create a dedicated empty database with separate migration/owner and least-privilege runtime roles (run as PostgreSQL superuser `postgres` in `psql` or pgAdmin):

```sql
CREATE ROLE ai_studio_migrator WITH LOGIN PASSWORD '<STRONG_MIGRATOR_PASSWORD>';
CREATE ROLE ai_studio_app_user WITH LOGIN PASSWORD '<STRONG_RUNTIME_PASSWORD>';

CREATE DATABASE campuspulse_dev OWNER ai_studio_migrator;
GRANT CONNECT ON DATABASE campuspulse_dev TO ai_studio_app_user;
```

*(Optionally tighten `public` schema creation privileges so only the owner can run DDL:)*

```sql
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM ai_studio_app_user;
```

---

## Database Migrations

This repository contains **3 additive SQL migration files** in `drizzle/`:

1. `drizzle/0001_phase1_auth.sql` — Extends `user_role` with `'faculty'`, adds `users.last_login_at`, creates `sessions` and `auth_bootstrap_state`.
2. `drizzle/0002_phase2a_safety_audit_profiles.sql` — Transactional migration creating `schema_migrations`, `audit_action` enum, profile columns on `users`, validation `CHECK` constraints, append-only `audit_logs` table with owner-owned immutability triggers, and `updated_at` triggers.
3. `drizzle/0003_dev_duel_modules.sql` — One-time guarded additive migration extending `audit_action`, creating 9 new enums, adding bilingual/targeting/attendance columns, creating 12 Phase 2B tables (`announcements`, `announcement_reads`, `notices`, `notice_acknowledgements`, `emergency_alerts`, `alert_acknowledgements`, `project_teams`, `team_members`, `team_applications`, `documents`, `document_blobs`, `notifications`), attaching `updated_at` triggers, and granting least-privilege runtime access to `ai_studio_app_user`.

### Important Notes

- There is **no `0000` baseline SQL file** in `drizzle/`. `0001_phase1_auth.sql` expects the 5 core baseline tables (`users`, `communities`, `memberships`, `activities`, `registrations`) and 4 base enums (`user_role`, `membership_role`, `activity_status`, `registration_status`) from `src/db/schema.ts` to exist first.
- Run all migrations as the **owner/migration role** (`SQL_ADMIN_USER`), **never** as `ai_studio_app_user` (migrations `0002` and `0003` explicitly abort if executed as `ai_studio_app_user`).
- **Do NOT use `psql -1` / `--single-transaction` for `0003_dev_duel_modules.sql`**, because `ALTER TYPE ... ADD VALUE IF NOT EXISTS` statements must commit outside `BEGIN ... COMMIT`.
- **Execution order** (after baseline tables exist):

```bash
psql -h 127.0.0.1 -p 5432 -U <SQL_ADMIN_USER> -d campuspulse_dev -v ON_ERROR_STOP=1 -f drizzle/0001_phase1_auth.sql
psql -h 127.0.0.1 -p 5432 -U <SQL_ADMIN_USER> -d campuspulse_dev -v ON_ERROR_STOP=1 -f drizzle/0002_phase2a_safety_audit_profiles.sql
psql -h 127.0.0.1 -p 5432 -U <SQL_ADMIN_USER> -d campuspulse_dev -v ON_ERROR_STOP=1 -f drizzle/0003_dev_duel_modules.sql
```

On local PostgreSQL (without Cloud SQL's `pg_read_all_data`/`pg_write_all_data`), ensure `ai_studio_app_user` also has `USAGE` on schema `public`, CRUD grants on the 6 pre-`0002` tables (`users`, `sessions`, `communities`, `memberships`, `activities`, `registrations`) + their serial sequences, and `SELECT, INSERT` on `auth_bootstrap_state`.

---

## Running the Application

### Development

Starts the Express API with Vite middleware (`http://localhost:3000`):

```bash
npm run dev
```

### Production Build & Start

```bash
npm run build
```

Then start the server in production mode (serves the built SPA from `dist/` and the REST API from `server.ts`):

```bash
# macOS / Linux
NODE_ENV=production npm start

# Windows PowerShell
$env:NODE_ENV="production"; npm start
```

---

## Testing & Verification Commands

All scripts defined in `package.json`:

| Command | Description |
|---|---|
| `npm run lint` | Runs TypeScript typechecking (`tsc --noEmit`). |
| `npm run test:unit` | Runs DB-free unit tests (`tests/phase2b-step1.test.ts` and `tests/phase2b-step3.test.ts`). |
| `npm run build` | Builds the production frontend bundle into `dist/` (`vite build`). |
| `npm run preview` | Previews the built Vite bundle locally (`vite preview`). |
| `npm run test` | Runs `tests/auth.test.ts` (requires an isolated test database). |
| `npm run db:generate` | Runs `drizzle-kit generate --config=src/db/drizzle.config.ts`. |
| `npm run db:push` | Runs `drizzle-kit push --config=src/db/drizzle.config.ts` (uses `SQL_ADMIN_USER` / `SQL_ADMIN_PASSWORD`). |

---

## Project Structure

```text
campuspulse/
├── drizzle/                      # Versioned additive SQL migrations (0000–0003)
├── server/                       # Express REST API backend
│   ├── app.ts                    # Express app, security headers, no-store cache rules
│   ├── config/env.ts             # Zod-validated server environment config
│   ├── controllers/              # Route handlers (auth, alerts, announcements, dashboards, health, notices, notifications, user, access)
│   ├── db/errors.ts              # PostgreSQL error code helpers
│   ├── middleware/               # Auth, CORS, error handler, rate limits, requestId, validation
│   ├── routes/                   # REST route definitions mounted under /api
│   ├── services/                 # Business logic, permissions, audit sanitizer, pure rules
│   └── validators/               # Zod request/query/param schemas
├── src/                          # React 19 + TypeScript + Tailwind CSS 4 frontend
│   ├── components/
│   │   ├── admin/                # User management & audit log views
│   │   ├── alerts/               # Emergency alerts view & global active alert banner
│   │   ├── announcements/        # Announcements feed & publishing modal
│   │   ├── auth/                 # Sign In, Administrator, Register Student & Admin Setup
│   │   ├── dashboards/           # Student, Organizer, Faculty & Admin dashboards
│   │   ├── layout/               # Sidebar, TopBar (theme + profile menu), LanguageToggle, AccessDenied, NotFound
│   │   ├── notices/              # Smart notices view
│   │   ├── notifications/        # Notification history & archives
│   │   ├── overview/             # StatusSummary, SchemaExplorer & ArchitectureMap
│   │   ├── profile/              # Profile management view
│   │   ├── security/             # Password change & session management
│   │   └── ui/                   # Reusable primitives (Button, Card, StatCard, Badge, Modal, Skeleton, etc.)
│   ├── context/                  # AuthContext & ThemeContext
│   ├── db/                       # Drizzle config, lazy pg.Pool, and schema.ts
│   ├── hooks/                    # Custom router & communications polling hook
│   ├── i18n/                     # English (en.ts) & Telugu (te.ts) dictionaries & context
│   ├── services/api.ts           # Typed frontend REST API client
│   ├── types/api.ts              # Shared TypeScript API contracts
│   └── utils/format.ts           # Formatting & label helpers
├── tests/                        # Unit & integration tests (DB-free unit suites + isolated DB helpers)
├── .env.example                  # Environment variable template (no real secrets)
├── server.ts                     # Server entrypoint (Express + Vite dev middleware / static dist)
├── vite.config.ts                # Vite configuration
└── tsconfig.json                 # TypeScript configuration
```

---

## Security Notes

- **Never commit `.env`, database credentials, private keys, or generated secrets.** `.gitignore` explicitly excludes `.env*` (keeping only `!.env.example`), `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.crt`, `*.zip`, `.aistudio/`, and local helper scripts.
- Opaque 256-bit Bearer session tokens are stored strictly **in React memory** (never `localStorage` or `sessionStorage`), and only SHA-256 token hashes are stored in PostgreSQL.
- Passwords are hashed using Node's `crypto.scrypt` with per-user random salts and timing-safe comparison.
- `public.audit_logs` is append-only at the PostgreSQL trigger layer (`BEFORE UPDATE/DELETE/TRUNCATE`).
- All sensitive `/api/*` prefixes return `Cache-Control: no-store` and `Pragma: no-cache`.

---

## Troubleshooting

- **`GET /api/health` returns `503 Degraded` (`database.status: "unconfigured"`):**
  Confirm `.env` exists in the project root with `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, and `SQL_PASSWORD` set, then restart `npm run dev` (the server loads `.env` only at startup).
- **`28P01: password authentication failed`:**
  Verify `SQL_USER` has `LOGIN` enabled in PostgreSQL and its password matches `SQL_PASSWORD` in `.env`.
- **`503 SCHEMA_MIGRATION_PENDING`:**
  Ensure `drizzle/0003_dev_duel_modules.sql` has been applied as `SQL_ADMIN_USER` (without `--single-transaction`).
- **`permission denied for schema public` when running migrations:**
  Verify `SQL_ADMIN_USER` owns the target database (`ALTER DATABASE campuspulse_dev OWNER TO ai_studio_migrator;`).
- **Two PostgreSQL versions installed locally (e.g., 15 and 18):**
  Explicitly set `SQL_PORT` in `.env` to match your target PostgreSQL instance.

---

## AI Usage Disclosure

In accordance with the **DEV DUEL** hackathon rules, we disclose that AI coding assistants (Google AI Studio / Antigravity) were used during development to assist with:

- Code scaffolding, TypeScript type definitions, and Drizzle ORM schema structuring.
- UI/UX layout polishing, light/dark theme tokens, and English/Telugu (`EN` / `తెలుగు`) translation drafting.
- Debugging PostgreSQL connectivity, Render deployment configuration, and README documentation.

All architecture decisions, database setup, security reviews, testing, and deployment verification were performed and understood by **Team Strawhats** (Vanga Akshaya and Mareedu Yashaswin Gandhi).
