# CampusPulse
### Beyond the Group Chat — A Unified Campus Workflow Platform

CampusPulse is a full-stack campus management and community platform designed to connect students, organizers, faculty and administrators through a centralized digital environment.

It aims to replace scattered WhatsApp groups, Google Forms and spreadsheets with structured campus communication and workflows.

**Live Website:** https://campuspulse-lsgr.onrender.com  
**GitHub Repository:** https://github.com/akshayavanga/CampusPulse

---

## Problem Statement

Campus activities often depend on multiple messaging groups, separate forms and spreadsheets. This creates challenges such as:

- Important announcements getting lost in conversations.
- Difficulty managing club and community registrations.
- Fragmented communication between students, organizers and faculty.
- Lack of centralized administrative oversight.
- Difficulty organizing and tracking campus activities.

CampusPulse addresses these challenges through a unified campus platform.

## Proposed Solution

CampusPulse provides a centralized, role-based platform where users can access campus information and workflows according to their responsibilities.

It brings campus communities, announcements, notices and administrative workflows into one application.

## Key Features

- **Role-Based Dashboards:** Dedicated dashboards for Students, Organizers, Faculty and Administrators.
- **Community and Club Management:** Community registration and administrator approval/rejection workflows.
- **Community Posts:** Structured communication within communities.
- **Announcements:** Centralized campus announcements.
- **Notices:** Organized campus notices and updates.
- **Alerts and Notifications:** In-app notification features.
- **Team Management:** Collaboration-oriented team management.
- **Document Management:** Organized document-related functionality.
- **User Profiles:** Account and profile management.
- **Audit History:** Administrative audit records for supported actions.
- **Security:** Authentication, session management and role-based access control.
- **Language Support:** English and Telugu.
- **Theme Support:** Light, Dark and System modes.
- **Responsive UI:** Interface designed for desktop and mobile screens.

## User Roles

| Role | Responsibilities |
|---|---|
| Student | Access campus information, announcements and available communities. |
| Organizer | Manage assigned community and campus activity workflows. |
| Faculty | Access faculty-oriented dashboard and campus information. |
| Administrator | Manage platform administration and review community registration requests. |

**Note:** Public administrator registration is disabled. Administrators must sign in using an existing administrator account.

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React, TypeScript, Vite |
| Styling | Tailwind CSS v4 |
| Backend | Node.js, Express, TypeScript |
| Database | PostgreSQL |
| ORM | Drizzle ORM |
| Validation | Zod |
| Deployment | Render |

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
          Drizzle ORM
               |
               v
        PostgreSQL Database
```

The frontend communicates with the backend through API endpoints. The backend handles application logic, validation, authentication and database operations.

## Database Migrations

CampusPulse uses versioned SQL migrations to manage database changes.

| Migration | Description |
|---|---|
| `0000_phase0_baseline.sql` | Baseline database schema |
| `0001_phase1_auth.sql` | Authentication and sessions |
| `0002_phase2a_safety_audit_profiles.sql` | Safety, audit and profile functionality |
| `0003_dev_duel_modules.sql` | Additional campus modules |
| `0004_communities_approval_and_posts.sql` | Community approval workflow and posts |

Apply migrations in the documented order using the migration instructions and database configuration included in the repository.

**Important:** Follow migration-specific instructions for enum changes. Do not run enum alterations inside a transaction when the migration specifies otherwise.

## Installation and Local Setup

### Prerequisites

- Node.js
- npm
- PostgreSQL

### 1. Clone the repository

```bash
git clone https://github.com/akshayavanga/CampusPulse.git
cd CampusPulse
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file in the project root and configure it using your local PostgreSQL credentials.

Example configuration:

```env
NODE_ENV=development
PORT=3000

SQL_HOST=127.0.0.1
SQL_DB_NAME=campuspulse_dev
SQL_USER=your_postgres_username
SQL_PASSWORD=your_postgres_password

SQL_ADMIN_USER=your_migration_username
SQL_ADMIN_PASSWORD=your_migration_password

APP_URL=http://localhost:3000
CORS_ORIGIN=http://localhost:3000

SESSION_TTL_HOURS=24
```

Configure any additional variables required by the project's environment validation schema.

**Security:** Never commit `.env` files, database passwords, administrator credentials or private API keys to GitHub.

### 4. Set up the database

- Create the PostgreSQL database.
- Configure the runtime and migration credentials.
- Apply the SQL migrations in the correct order.
- Verify that the required database tables are available.

Refer to the repository's migration files and configuration for the exact database setup.

### 5. Start the development server

```bash
npm run dev
```

Open the application at:

```text
http://localhost:3000
```

### 6. Build for production

```bash
npm run build
```

### 7. Run TypeScript checks

```bash
npm run lint
```

## Testing

The project includes unit and integration tests to verify important application functionality.

Run the available test scripts defined in `package.json`.

## Live Deployment

CampusPulse is deployed using Render.

**Application:** https://campuspulse-lsgr.onrender.com

**Health Check:** https://campuspulse-lsgr.onrender.com/api/health

The production application uses a connected PostgreSQL database.

## Security Practices

- Role-based access control.
- Password hashing using scrypt.
- Opaque session tokens with database-stored token digests.
- Environment-based secret management.
- Input and environment validation.
- Restricted administrator registration.
- Administrative audit records for supported actions.

## AI Usage Disclosure

AI tools were used as development assistance during the creation and refinement of CampusPulse.

The tools included:

- **ChatGPT:** Used for brainstorming, problem analysis, technical guidance, documentation, debugging assistance and report preparation.
- **Google Gemini:** Used for development assistance, exploring implementation approaches and refining project ideas.
- **Antigravity:** Used to assist with code development, frontend refinement, debugging and development verification.

AI assistance supported parts of the development process, including UI/UX improvements, troubleshooting, code suggestions and documentation.

The team reviewed and integrated the project changes, configured the application and database, tested functionality and handled deployment.

AI tools were used as supporting tools; they did not replace the team's responsibility for the project implementation and final submission.

## Future Enhancements

- Enhanced club discovery and membership management.
- More comprehensive event and attendance workflows.
- Improved organizer and faculty tools.
- Advanced administrative analytics.
- Expanded automated testing.
- Further accessibility and UI/UX improvements.

## Team Strawhats

**Team Members**

- Vanga Akshaya
- Mareedu Yashaswin Gandhi

**Hackathon:** Dev Duel — Elan and nVision, IIT Hyderabad

## Project Links

- [Live CampusPulse Website](https://campuspulse-lsgr.onrender.com)
- [GitHub Repository](https://github.com/akshayavanga/CampusPulse)

---

**CampusPulse — Beyond the Group Chat.**
