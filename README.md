# CampusPulse

### Beyond the Group Chat — A Unified Campus Workflow Platform

CampusPulse is a full-stack college community, communication and campus management platform built with React, TypeScript, Express.js, Drizzle ORM and PostgreSQL.

It aims to replace scattered WhatsApp groups, Google Forms and spreadsheets with a centralized platform for campus communication, community management and administrative workflows.

**Live Demo:** https://campuspulse-lsgr.onrender.com

**GitHub Repository:** https://github.com/akshayavanga/CampusPulse

---

## Team Strawhats

**Team Members**
- Vanga Akshaya
- Mareedu Yashaswin Gandhi

**Hackathon:** DEV DUEL — Elan & nVision × Lambda, IIT Hyderabad

**Theme:** Beyond the Group Chat — Replacing the campus workflows that run on WhatsApp groups and Google Forms.

---

## Problem Statement

Campus activities often depend on multiple messaging groups, separate Google Forms and spreadsheets. This creates several challenges:

- Important announcements get lost in conversations.
- Club and community registrations are difficult to organize.
- Communication between students, organizers and faculty is fragmented.
- Attendance, registrations and campus activities are difficult to track.
- Administrators lack a centralized view of campus operations.
- Students have to navigate multiple platforms to access campus information.

CampusPulse addresses these problems through a unified, role-based campus platform.

## Proposed Solution

CampusPulse provides a centralized digital environment where students, organizers, faculty and administrators can manage campus communication and activities according to their roles.

The platform combines announcements, notices, emergency alerts, communities, team workflows, notifications and administrative tools in one application.

---

## Key Features

- **Role-Based Dashboards:** Dedicated dashboards for Students, Organizers, Faculty and Administrators.
- **Community and Club Management:** Community registration, administrative approval and rejection workflows.
- **Community Posts:** Structured communication within communities.
- **Announcements:** Campus announcements with targeting, scheduling, pinning, read tracking and archiving.
- **Smart Notices:** Time-bound notices with priority levels, targeting, expiry handling and optional acknowledgement tracking.
- **Emergency Alerts:** Severity-based emergency broadcasts with acknowledgement and resolution workflows.
- **Notification History:** Individual notification inboxes, unread counters, read status and archive functionality.
- **Team Management:** Collaboration-oriented project teams and membership workflows.
- **Document Management:** Document-related functionality and storage support.
- **Account and Profile Management:** User registration, login, profile updates and account settings.
- **Session Security:** Password changes, active session listing and session revocation.
- **Administration:** User management, role updates, account activation/deactivation and audit history.
- **Audit Logging:** Administrative audit records for supported actions.
- **Bilingual Interface:** English and Telugu language support.
- **Theme Support:** Light, Dark and System appearance modes.
- **Responsive Interface:** Desktop, tablet and mobile-friendly navigation.

---

## User Roles

| Role | Access and Capabilities |
|---|---|
| Student | Student dashboard, announcements, smart notices, emergency alerts, notifications, profile and security settings. |
| Organizer | Organizer dashboard, managed communities, events, registrations and capacity summaries, along with student-facing communication features. |
| Faculty | Faculty dashboard, department-scoped summaries, announcements, notices, emergency alerts and compliance information. |
| Administrator | Campus-wide administration, user management, audit history, communication management and community registration review. |

**Administrator Registration:** Public registration assigns the Student role. Public Administrator registration is disabled. The first administrator is initialized through the server-side `ADMIN_BOOTSTRAP_KEY` mechanism.

---

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite 8 |
| Styling | Tailwind CSS 4 |
| Icons | Lucide React |
| Backend | Node.js, Express 4, TypeScript |
| Validation | Zod 4 |
| Database | PostgreSQL 18 |
| ORM | Drizzle ORM |
| Database Driver | PostgreSQL `pg` |
| Development Runtime | `tsx` |
| Deployment | Render |
| Fonts | Plus Jakarta Sans, Noto Sans Telugu, IBM Plex Mono |

---

## System Architecture

```text
                  Users
                    |
                    v
        React + TypeScript Frontend
                    |
                    v
             Express REST API
                    |
                    v
              Middleware
                    |
                    v
             Controllers
                    |
                    v
              Services
                    |
                    v
               Drizzle ORM
                    |
                    v
            PostgreSQL Database
```

The frontend communicates with the backend through REST API endpoints.

The Express backend handles authentication, authorization, validation, business logic and database operations. PostgreSQL stores application data, while Drizzle ORM manages database interactions.

---

## Prerequisites

Install the following tools before running CampusPulse locally:

- Node.js (tested with v24.20.0).
- npm (tested with v11.19.0).
- PostgreSQL (tested with PostgreSQL 18.7).
- `psql` command-line utility for applying SQL migrations.
- Git.

The repository also contains `bun.lock` if using Bun.

---

## Installation

### 1. Clone the repository

```bash
git clone https://github.com/akshayavanga/CampusPulse.git
cd CampusPulse
```

### 2. Install dependencies

```bash
npm install
```

Use standard `npm install`. Avoid `--force` or `--legacy-peer-deps` unless a specific dependency issue requires investigation.

---

## Environment Configuration

Copy the included environment template.

**Windows PowerShell:**

```powershell
Copy-Item .env.example .env
```

**macOS / Linux:**

```bash
cp .env.example .env
```

Configure the values in `.env` using your local PostgreSQL credentials.

### Environment Variables

| Variable | Required | Description |
|---|---|---|
| `NODE_ENV` | Yes | Runtime environment: development, production or test. |
| `PORT` | Yes | Express server HTTP port. |
| `CORS_ORIGIN` | Optional | Allowed frontend origins. |
| `APP_URL` | Optional | Public application URL. |
| `SQL_HOST` | Yes | PostgreSQL hostname. |
| `SQL_PORT` | Optional | PostgreSQL port; defaults to 5432. |
| `SQL_DB_NAME` | Yes | PostgreSQL database name. |
| `SQL_USER` | Yes | Runtime PostgreSQL user. |
| `SQL_PASSWORD` | Yes | Runtime PostgreSQL password. |
| `SQL_ADMIN_USER` | For migrations | Database owner/migration role. |
| `SQL_ADMIN_PASSWORD` | For migrations | Migration role password. |
| `ADMIN_BOOTSTRAP_KEY` | For first-admin setup | Server-side secret used for initial administrator setup. |
| `SESSION_TTL_HOURS` | Optional | Session lifetime in hours. |
| `GEMINI_API_KEY` | Optional | Server-side Gemini integration key, if used. |

Example local configuration:

```env
NODE_ENV=development
PORT=3000

SQL_HOST=127.0.0.1
SQL_PORT=5432
SQL_DB_NAME=campuspulse_dev
SQL_USER=your_runtime_username
SQL_PASSWORD=your_runtime_password

SQL_ADMIN_USER=your_migration_username
SQL_ADMIN_PASSWORD=your_migration_password

APP_URL=http://localhost:3000
CORS_ORIGIN=http://localhost:3000

SESSION_TTL_HOURS=24
```

Add other variables required by the current `.env.example` and server environment validation schema.

**Security:** Never commit `.env` files, database credentials, administrator credentials or private API keys to GitHub. Never expose database secrets through frontend variables prefixed with `VITE_`.

---

## PostgreSQL Database Setup

Create a dedicated PostgreSQL database with separate migration and runtime roles.

Run the following commands as a PostgreSQL superuser in pgAdmin or `psql`:

```sql
CREATE ROLE ai_studio_migrator
WITH LOGIN PASSWORD '<STRONG_MIGRATOR_PASSWORD>';

CREATE ROLE ai_studio_app_user
WITH LOGIN PASSWORD '<STRONG_RUNTIME_PASSWORD>';

CREATE DATABASE campuspulse_dev
OWNER ai_studio_migrator;

GRANT CONNECT ON DATABASE campuspulse_dev
TO ai_studio_app_user;
```

Optionally restrict schema creation privileges:

```sql
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

REVOKE CREATE ON SCHEMA public
FROM ai_studio_app_user;
```

Use the migration role for schema changes and the runtime role for normal application database access.

Configure both roles in the local `.env` file.

---

## Database Migrations

CampusPulse uses versioned SQL migrations to manage PostgreSQL schema changes.

The migration files are located in the `drizzle/` directory.

| Migration | Description |
|---|---|
| `0000_phase0_baseline.sql` | Baseline database schema and foundational structures. |
| `0001_phase1_auth.sql` | Authentication, sessions and administrator bootstrap structures. |
| `0002_phase2a_safety_audit_profiles.sql` | Profile fields, validation constraints and audit logging. |
| `0003_dev_duel_modules.sql` | Announcements, notices, alerts, teams, documents and notifications. |
| `0004_communities_approval_and_posts.sql` | Community approval workflow, community posts and related database changes. |

### Important Migration Notes

- Apply migrations in the correct sequence, starting with the baseline migration.
- Run schema migrations using the database owner/migration role configured as `SQL_ADMIN_USER`.
- Do not run migrations using the least-privilege runtime role.
- Some enum alterations must execute outside transactions.
- Do not use `psql -1` or `--single-transaction` for migrations containing enum changes that must commit outside a transaction.
- Follow the transaction boundaries specified in each migration file.

### Migration Execution

For a fresh database, apply the migration files in the documented order:

```bash
psql -h 127.0.0.1 -p 5432 -U <SQL_ADMIN_USER> -d campuspulse_dev -v ON_ERROR_STOP=1 -f drizzle/0000_phase0_baseline.sql

psql -h 127.0.0.1 -p 5432 -U <SQL_ADMIN_USER> -d campuspulse_dev -v ON_ERROR_STOP=1 -f drizzle/0001_phase1_auth.sql

psql -h 127.0.0.1 -p 5432 -U <SQL_ADMIN_USER> -d campuspulse_dev -v ON_ERROR_STOP=1 -f drizzle/0002_phase2a_safety_audit_profiles.sql

psql -h 127.0.0.1 -p 5432 -U <SQL_ADMIN_USER> -d campuspulse_dev -v ON_ERROR_STOP=1 -f drizzle/0003_dev_duel_modules.sql
```

For migration `0004`, follow its two-stage instructions:

1. Apply the enum alterations outside a transaction.
2. Apply the remaining transactional schema changes as specified in the migration file.

Do not combine those stages into a single transaction.

For an existing database that has already applied earlier migrations, do not blindly rerun the entire sequence. Check the database migration state first and apply only the pending migration steps.

On local PostgreSQL installations, ensure the runtime role has the required schema usage, table privileges and sequence privileges.

---

## Running the Application

### Development

Start the Express server with Vite development middleware:

```bash
npm run dev
```

Open the application:

```text
http://localhost:3000
```

### Production Build

Build the frontend:

```bash
npm run build
```

Start the production server:

**Windows PowerShell:**

```powershell
$env:NODE_ENV="production"
npm start
```

**macOS / Linux:**

```bash
NODE_ENV=production npm start
```

The production server serves the built frontend from `dist/` and provides the REST API.

---

## Testing and Verification Commands

The project provides scripts for typechecking, testing and building.

| Command | Description |
|---|---|
| `npm run lint` | TypeScript typechecking using `tsc --noEmit`. |
| `npm run test:unit` | Runs database-free unit test suites. |
| `npm run build` | Builds the production frontend bundle. |
| `npm run preview` | Previews the built Vite application. |
| `npm run test` | Runs authentication tests and requires an isolated test database. |
| `npm run db:generate` | Generates Drizzle migration files. |
| `npm run db:push` | Runs Drizzle schema push using migration credentials. |

Use the test database for integration and authentication tests. Do not run test setup against the production database.

---

## Project Structure

The following structure documents the main directories, important files and their responsibilities.

```text
CampusPulse/
│
├── drizzle/                              # Versioned SQL migrations
│   ├── 0000_phase0_baseline.sql
│   ├── 0001_phase1_auth.sql
│   ├── 0002_phase2a_safety_audit_profiles.sql
│   ├── 0003_dev_duel_modules.sql
│   └── 0004_communities_approval_and_posts.sql
│
├── server/                               # Express REST API backend
│   ├── app.ts                            # Express application and security settings
│   ├── config/
│   │   └── env.ts                        # Zod-validated environment configuration
│   ├── controllers/                      # API request handlers
│   ├── db/
│   │   └── errors.ts                     # PostgreSQL error helpers
│   ├── middleware/                       # Authentication, CORS, validation and error handling
│   ├── routes/                           # REST API route definitions
│   ├── services/                         # Business logic, permissions and audit utilities
│   └── validators/                       # Zod request, query and parameter schemas
│
├── src/                                  # React frontend and database source
│   ├── components/
│   │   ├── admin/                        # User management and audit history
│   │   ├── alerts/                       # Emergency alerts and active alert banner
│   │   ├── announcements/                # Announcement feed and publishing
│   │   ├── auth/                         # Login, registration and administrator setup
│   │   ├── dashboards/                   # Student, Organizer, Faculty and Admin dashboards
│   │   ├── layout/                       # Sidebar, TopBar and navigation components
│   │   ├── notices/                      # Smart notices
│   │   ├── notifications/                # Notification history and archives
│   │   ├── overview/                     # Status summary, schema and architecture views
│   │   ├── profile/                      # Profile management
│   │   ├── security/                     # Password and session management
│   │   └── ui/                           # Reusable interface components
│   │
│   ├── context/                          # Authentication and theme contexts
│   ├── db/
│   │   ├── schema.ts                     # Drizzle database schema
│   │   ├── index.ts                      # PostgreSQL connection and pool
│   │   └── drizzle.config.ts             # Drizzle Kit configuration
│   ├── hooks/                            # Custom React hooks and polling logic
│   ├── i18n/                             # English and Telugu translations
│   ├── services/
│   │   └── api.ts                        # Typed frontend API client
│   ├── types/
│   │   └── api.ts                        # Shared TypeScript API contracts
│   └── utils/
│       └── format.ts                     # Formatting and label helpers
│
├── tests/                                # Unit and integration tests
│
├── .env.example                          # Environment variable template
├── .gitignore                            # Git ignore configuration
├── bun.lock                              # Bun dependency lock file
├── index.html                            # Frontend HTML entry point
├── metadata.json                         # Project metadata
├── package.json                          # Dependencies and npm scripts
├── package-lock.json                     # npm dependency lock file
├── server.ts                             # Application server entry point
├── tsconfig.json                         # TypeScript configuration
├── vite.config.ts                        # Vite configuration
└── README.md                             # Project documentation
```

---

## Security Practices

CampusPulse incorporates several security measures:

- **Password Security:** Passwords are hashed using Node.js `crypto.scrypt` with per-user random salts.
- **Session Security:** Opaque 256-bit bearer session tokens are stored in React memory rather than browser local storage or session storage.
- **Database Session Protection:** Only SHA-256 token digests are stored in PostgreSQL.
- **Role-Based Access:** Access to application features is restricted according to user roles.
- **Database Permissions:** Separate migration and least-privilege runtime roles.
- **Input Validation:** Request data and environment variables are validated using Zod.
- **Audit Protection:** Audit logs are designed to be append-only, with PostgreSQL trigger-level protections.
- **Cache Protection:** Sensitive API responses use no-store cache policies.
- **Secret Management:** Credentials and API keys are maintained in server-side environment variables.
- **Administrator Protection:** Public administrator registration is disabled.

---

## Live Deployment

CampusPulse is deployed using Render.

**Live Application:**

https://campuspulse-lsgr.onrender.com

**API Health Check:**

https://campuspulse-lsgr.onrender.com/api/health

The production application uses a connected PostgreSQL database.

---

## Troubleshooting

| Problem | Suggested Resolution |
|---|---|
| Database status is unconfigured | Verify that `.env` exists in the project root and contains the required database settings. Restart the server after changing environment variables. |
| PostgreSQL error `28P01` | Verify that the PostgreSQL username and password match the local database role. |
| Database connection refused | Check that PostgreSQL is running and that `SQL_HOST` and `SQL_PORT` point to the correct instance. |
| Schema migration pending | Check which migration is missing and apply the pending migration using the migration role. |
| Permission denied for schema `public` | Verify that the migration role owns the target database and has the required schema privileges. |
| Multiple PostgreSQL versions installed | Set `SQL_PORT` to the port of the intended PostgreSQL instance. |
| Administrator login unavailable | Verify that the initial administrator setup has been completed and that public administrator registration remains disabled. |

For database-related problems, check the server logs and the `/api/health` endpoint.

---

## AI Usage Disclosure

In accordance with the DEV DUEL hackathon requirements, we disclose that AI-assisted development tools were used during the development of CampusPulse.

The tools included:

- **Google AI Studio / Gemini:** Used for development assistance, code scaffolding, implementation suggestions and exploring technical approaches.
- **Antigravity:** Used to assist with code development, frontend refinement, UI/UX improvements, debugging and development verification.
- **ChatGPT:** Used for brainstorming, problem analysis, technical guidance, debugging assistance, documentation and project report preparation.

AI assistance supported parts of the development process, including:

- TypeScript code suggestions and implementation guidance.
- Drizzle ORM schema and database migration assistance.
- UI/UX refinement and responsive layout improvements.
- Light and dark theme refinement.
- English and Telugu translation assistance.
- PostgreSQL troubleshooting and deployment configuration.
- README and project documentation preparation.

The team reviewed and integrated project changes, configured the application and database, verified functionality, performed testing and handled deployment.

AI tools were used as supporting development tools and did not replace the team's responsibility for understanding, reviewing and delivering the project.

---

## Future Enhancements

- Enhanced club discovery and membership management.
- More comprehensive event and attendance workflows.
- Improved organizer and faculty tools.
- Advanced administrative analytics and reporting.
- Expanded automated testing.
- Further accessibility and UI/UX improvements.

---

## Project Links

**Live Website:** https://campuspulse-lsgr.onrender.com

**GitHub Repository:** https://github.com/akshayavanga/CampusPulse

---

**CampusPulse — Beyond the Group Chat.**
