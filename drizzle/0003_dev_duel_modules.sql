-- =============================================================================
-- CampusPulse Phase 2B: DEV DUEL Final-Year Major Project Modules
-- Migration file: drizzle/0003_dev_duel_modules.sql
--
-- DO NOT RUN AUTOMATICALLY. Review and apply only with explicit owner approval
-- against an isolated database or authorized migration environment.
--
-- EXECUTION MODEL:
--   * One-time guarded, strictly additive migration (NOT silently rerunnable:
--     re-running after completion intentionally raises SQLSTATE 23505).
--     Individual DDL guards (IF NOT EXISTS / pg_constraint checks) exist to
--     prevent conflicts when objects are partially present before recording.
--   * ZERO DROP, TRUNCATE, DELETE, or destructive ALTER statements.
--   * Preserves all 9 existing tables, 5 existing enums, organizer role,
--     ON DELETE RESTRICT ownership FKs, append-only audit_logs triggers,
--     and all Phase 1 / Phase 2A constraints and indexes.
--   * PostgreSQL rule: ALTER TYPE ... ADD VALUE IF NOT EXISTS executes OUTSIDE
--     BEGIN ... COMMIT so new enum labels are committed before any subsequent
--     transaction references them.
--   * Safe execution procedure (do NOT use -1 / --single-transaction):
--       psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f drizzle/0003_dev_duel_modules.sql
--     Wrapping this script in an outer transaction (e.g., psql --single-transaction)
--     is prohibited because enum label additions must commit before BEGIN ... COMMIT.
--   * Safe on both Cloud SQL (conditional least-privilege grants if
--     ai_studio_app_user exists) and local Docker PostgreSQL 18 (no hardcoded
--     Cloud SQL role dependencies).
--
-- INVENTORY:
--   * Existing enum extended: audit_action (+19 values -> 31 total)
--   * New enums (9):          notice_priority, alert_severity, alert_status,
--                             alert_ack_status, team_status, team_member_role,
--                             team_application_status, document_category,
--                             notification_type
--   * Existing tables (+cols): communities (+4), activities (+4), registrations (+3)
--   * New tables (12):        announcements, announcement_reads, notices,
--                             notice_acknowledgements, emergency_alerts,
--                             alert_acknowledgements, project_teams,
--                             team_members, team_applications, documents,
--                             document_blobs, notifications
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 0. Migration owner safety guard (executed before enum extensions)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF current_user = 'ai_studio_app_user' THEN
    RAISE EXCEPTION 'Migration must run as the owner/migration role, not ai_studio_app_user.'
      USING ERRCODE = '42501';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Extend existing public.audit_action enum OUTSIDE transaction block
-- ---------------------------------------------------------------------------
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'announcement.published';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'announcement.updated';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'announcement.archived';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'notice.published';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'notice.updated';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'notice.archived';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'notice.deleted';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'alert.broadcasted';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'alert.resolved';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'event.created';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'event.updated';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'event.cancelled';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'event.attendance_marked';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'community.created';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'community.updated';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'team.created';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'team.closed';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'document.uploaded';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'document.deleted';

BEGIN;

-- ---------------------------------------------------------------------------
-- 2. Verify prerequisite migration state & prevent duplicate recording
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NULL THEN
    RAISE EXCEPTION 'Required table public.schema_migrations is missing. Apply Phase 2A baseline first.';
  END IF;

  IF to_regprocedure('public.campuspulse_phase2a_set_updated_at()') IS NULL THEN
    RAISE EXCEPTION 'Required trigger function public.campuspulse_phase2a_set_updated_at() is missing.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "public"."schema_migrations"
    WHERE "version" = '0003_dev_duel_modules'
  ) THEN
    RAISE EXCEPTION 'Migration 0003_dev_duel_modules is already applied.'
      USING ERRCODE = '23505';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3. New ENUM types (9)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'notice_priority'
  ) THEN
    CREATE TYPE "public"."notice_priority" AS ENUM ('low', 'normal', 'high', 'urgent');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'alert_severity'
  ) THEN
    CREATE TYPE "public"."alert_severity" AS ENUM ('low', 'medium', 'high', 'critical');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'alert_status'
  ) THEN
    CREATE TYPE "public"."alert_status" AS ENUM ('active', 'resolved');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'alert_ack_status'
  ) THEN
    CREATE TYPE "public"."alert_ack_status" AS ENUM ('acknowledged', 'safe', 'need_help');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'team_status'
  ) THEN
    CREATE TYPE "public"."team_status" AS ENUM ('recruiting', 'full', 'closed');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'team_member_role'
  ) THEN
    CREATE TYPE "public"."team_member_role" AS ENUM ('lead', 'member');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'team_application_status'
  ) THEN
    CREATE TYPE "public"."team_application_status" AS ENUM ('pending', 'accepted', 'rejected', 'withdrawn');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'document_category'
  ) THEN
    CREATE TYPE "public"."document_category" AS ENUM (
      'syllabus',
      'circular',
      'form',
      'event_material',
      'club_resource',
      'project_guide',
      'other'
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'notification_type'
  ) THEN
    CREATE TYPE "public"."notification_type" AS ENUM (
      'emergency_alert',
      'notice',
      'announcement',
      'event',
      'team',
      'document',
      'system'
    );
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Additive columns on existing tables (preserving all existing constraints)
-- ---------------------------------------------------------------------------

-- 4a. public.communities (bilingual text, soft-archive flag, advisor RESTRICT FK)
ALTER TABLE "public"."communities"
  ADD COLUMN IF NOT EXISTS "name_te" text,
  ADD COLUMN IF NOT EXISTS "description_te" text,
  ADD COLUMN IF NOT EXISTS "is_active" boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "faculty_advisor_id" integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'communities_faculty_advisor_id_users_id_fk'
      AND conrelid = 'public.communities'::regclass
  ) THEN
    ALTER TABLE "public"."communities"
      ADD CONSTRAINT "communities_faculty_advisor_id_users_id_fk"
      FOREIGN KEY ("faculty_advisor_id") REFERENCES "public"."users"("id") ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_communities_te_bounds'
      AND conrelid = 'public.communities'::regclass
  ) THEN
    ALTER TABLE "public"."communities"
      ADD CONSTRAINT "chk_communities_te_bounds"
      CHECK (
        ("name_te" IS NULL OR char_length("name_te") <= 160)
        AND ("description_te" IS NULL OR char_length("description_te") <= 2500)
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "idx_communities_faculty_advisor"
  ON "public"."communities" USING btree ("faculty_advisor_id")
  WHERE ("faculty_advisor_id" IS NOT NULL);

-- 4b. public.activities (bilingual text & optional targeting; community_id remains NOT NULL)
ALTER TABLE "public"."activities"
  ADD COLUMN IF NOT EXISTS "title_te" text,
  ADD COLUMN IF NOT EXISTS "description_te" text,
  ADD COLUMN IF NOT EXISTS "target_department" text,
  ADD COLUMN IF NOT EXISTS "target_graduation_year" integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_activities_te_and_target_bounds'
      AND conrelid = 'public.activities'::regclass
  ) THEN
    ALTER TABLE "public"."activities"
      ADD CONSTRAINT "chk_activities_te_and_target_bounds"
      CHECK (
        ("title_te" IS NULL OR char_length("title_te") <= 200)
        AND ("description_te" IS NULL OR char_length("description_te") <= 6000)
        AND ("target_department" IS NULL OR ("target_department" = btrim("target_department") AND char_length("target_department") BETWEEN 1 AND 100))
        AND ("target_graduation_year" IS NULL OR ("target_graduation_year" >= 1950 AND "target_graduation_year" <= 2100))
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "idx_activities_target_dept_year"
  ON "public"."activities" USING btree (lower("target_department"), "target_graduation_year");

-- 4c. public.registrations (attendance audit fields + updated_at)
ALTER TABLE "public"."registrations"
  ADD COLUMN IF NOT EXISTS "attendance_marked_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "attendance_marked_by_id" integer,
  ADD COLUMN IF NOT EXISTS "updated_at" timestamp with time zone NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'registrations_attendance_marked_by_id_users_id_fk'
      AND conrelid = 'public.registrations'::regclass
  ) THEN
    ALTER TABLE "public"."registrations"
      ADD CONSTRAINT "registrations_attendance_marked_by_id_users_id_fk"
      FOREIGN KEY ("attendance_marked_by_id") REFERENCES "public"."users"("id") ON DELETE RESTRICT;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 5. New tables (12)
-- ---------------------------------------------------------------------------

-- 5.1 public.announcements
CREATE TABLE IF NOT EXISTS "public"."announcements" (
  "id" serial PRIMARY KEY NOT NULL,
  "author_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "title" text NOT NULL,
  "title_te" text,
  "body" text NOT NULL,
  "body_te" text,
  "category" text NOT NULL DEFAULT 'general',
  "target_department" text,
  "target_graduation_year" integer,
  "is_pinned" boolean NOT NULL DEFAULT false,
  "published_at" timestamp with time zone NOT NULL DEFAULT now(),
  "archived_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "chk_announcements_text_bounds"
    CHECK (
      "title" = btrim("title") AND char_length("title") BETWEEN 3 AND 160
      AND ("title_te" IS NULL OR char_length("title_te") <= 220)
      AND char_length(btrim("body")) BETWEEN 5 AND 5000
      AND ("body_te" IS NULL OR char_length("body_te") <= 6000)
      AND "category" = lower(btrim("category")) AND char_length("category") BETWEEN 2 AND 40
    ),
  CONSTRAINT "chk_announcements_target_bounds"
    CHECK (
      ("target_department" IS NULL OR ("target_department" = btrim("target_department") AND char_length("target_department") BETWEEN 1 AND 100))
      AND ("target_graduation_year" IS NULL OR ("target_graduation_year" >= 1950 AND "target_graduation_year" <= 2100))
    )
);

CREATE INDEX IF NOT EXISTS "idx_announcements_active_feed"
  ON "public"."announcements" USING btree ("archived_at", "is_pinned" DESC, "published_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_announcements_target_dept"
  ON "public"."announcements" USING btree (lower("target_department"), "target_graduation_year");
CREATE INDEX IF NOT EXISTS "idx_announcements_author"
  ON "public"."announcements" USING btree ("author_id", "published_at" DESC);

-- 5.2 public.announcement_reads
CREATE TABLE IF NOT EXISTS "public"."announcement_reads" (
  "announcement_id" integer NOT NULL REFERENCES "public"."announcements"("id") ON DELETE CASCADE,
  "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE CASCADE,
  "read_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "announcement_reads_pkey" PRIMARY KEY ("announcement_id", "user_id")
);

CREATE INDEX IF NOT EXISTS "idx_announcement_reads_user"
  ON "public"."announcement_reads" USING btree ("user_id", "read_at" DESC);

-- 5.3 public.notices (smart notices with department/year/role targeting & expiry)
CREATE TABLE IF NOT EXISTS "public"."notices" (
  "id" serial PRIMARY KEY NOT NULL,
  "author_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "title" text NOT NULL,
  "title_te" text,
  "body" text NOT NULL,
  "body_te" text,
  "priority" "public"."notice_priority" NOT NULL DEFAULT 'normal',
  "target_department" text,
  "target_graduation_year" integer,
  "target_role" "public"."user_role",
  "is_pinned" boolean NOT NULL DEFAULT false,
  "requires_acknowledgement" boolean NOT NULL DEFAULT false,
  "starts_at" timestamp with time zone NOT NULL DEFAULT now(),
  "expires_at" timestamp with time zone NOT NULL,
  "archived_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "chk_notices_expiry_after_start" CHECK ("expires_at" > "starts_at"),
  CONSTRAINT "chk_notices_text_bounds"
    CHECK (
      "title" = btrim("title") AND char_length("title") BETWEEN 3 AND 160
      AND ("title_te" IS NULL OR char_length("title_te") <= 220)
      AND char_length(btrim("body")) BETWEEN 5 AND 5000
      AND ("body_te" IS NULL OR char_length("body_te") <= 6000)
    ),
  CONSTRAINT "chk_notices_target_bounds"
    CHECK (
      ("target_department" IS NULL OR ("target_department" = btrim("target_department") AND char_length("target_department") BETWEEN 1 AND 100))
      AND ("target_graduation_year" IS NULL OR ("target_graduation_year" >= 1950 AND "target_graduation_year" <= 2100))
    )
);

CREATE INDEX IF NOT EXISTS "idx_notices_active_expiry"
  ON "public"."notices" USING btree ("archived_at", "expires_at", "is_pinned" DESC);
CREATE INDEX IF NOT EXISTS "idx_notices_target_dept_year"
  ON "public"."notices" USING btree (lower("target_department"), "target_graduation_year");
CREATE INDEX IF NOT EXISTS "idx_notices_author"
  ON "public"."notices" USING btree ("author_id", "created_at" DESC);

-- 5.3b public.notice_acknowledgements
CREATE TABLE IF NOT EXISTS "public"."notice_acknowledgements" (
  "notice_id" integer NOT NULL REFERENCES "public"."notices"("id") ON DELETE CASCADE,
  "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE CASCADE,
  "acknowledged_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "notice_acknowledgements_pkey" PRIMARY KEY ("notice_id", "user_id")
);

CREATE INDEX IF NOT EXISTS "idx_notice_acknowledgements_user"
  ON "public"."notice_acknowledgements" USING btree ("user_id", "acknowledged_at" DESC);

-- 5.4 public.emergency_alerts
CREATE TABLE IF NOT EXISTS "public"."emergency_alerts" (
  "id" serial PRIMARY KEY NOT NULL,
  "created_by_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "title" text NOT NULL,
  "title_te" text,
  "message" text NOT NULL,
  "message_te" text,
  "instructions" text,
  "instructions_te" text,
  "severity" "public"."alert_severity" NOT NULL DEFAULT 'medium',
  "target_department" text,
  "target_graduation_year" integer,
  "target_role" "public"."user_role",
  "status" "public"."alert_status" NOT NULL DEFAULT 'active',
  "resolved_at" timestamp with time zone,
  "resolved_by_id" integer REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "resolution_note" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "chk_emergency_alerts_text_bounds"
    CHECK (
      "title" = btrim("title") AND char_length("title") BETWEEN 3 AND 160
      AND ("title_te" IS NULL OR char_length("title_te") <= 220)
      AND char_length(btrim("message")) BETWEEN 5 AND 3000
      AND ("message_te" IS NULL OR char_length("message_te") <= 4000)
      AND ("instructions" IS NULL OR char_length("instructions") <= 2000)
      AND ("instructions_te" IS NULL OR char_length("instructions_te") <= 2500)
      AND ("resolution_note" IS NULL OR char_length("resolution_note") <= 1000)
    ),
  CONSTRAINT "chk_emergency_alerts_target_dept"
    CHECK (
      "target_department" IS NULL
      OR ("target_department" = btrim("target_department") AND char_length("target_department") BETWEEN 1 AND 100)
    ),
  CONSTRAINT "chk_emergency_alerts_target_bounds"
    CHECK (
      ("target_graduation_year" IS NULL OR ("target_graduation_year" >= 1950 AND "target_graduation_year" <= 2100))
      AND ("target_role" IS NULL OR "target_role" IN ('student', 'organizer', 'faculty', 'admin'))
    ),
  CONSTRAINT "chk_emergency_alerts_resolution_consistency"
    CHECK (
      ("status" = 'active' AND "resolved_at" IS NULL AND "resolved_by_id" IS NULL)
      OR ("status" = 'resolved' AND "resolved_at" IS NOT NULL AND "resolved_by_id" IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS "idx_emergency_alerts_status_created"
  ON "public"."emergency_alerts" USING btree ("status", "severity", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_emergency_alerts_target_dept"
  ON "public"."emergency_alerts" USING btree (lower("target_department"), "status");
CREATE INDEX IF NOT EXISTS "idx_emergency_alerts_author"
  ON "public"."emergency_alerts" USING btree ("created_by_id", "created_at" DESC);

-- 5.5 public.alert_acknowledgements
CREATE TABLE IF NOT EXISTS "public"."alert_acknowledgements" (
  "id" serial PRIMARY KEY NOT NULL,
  "alert_id" integer NOT NULL REFERENCES "public"."emergency_alerts"("id") ON DELETE CASCADE,
  "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE CASCADE,
  "status" "public"."alert_ack_status" NOT NULL DEFAULT 'acknowledged',
  "note" text,
  "acknowledged_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "chk_alert_ack_note_length"
    CHECK ("note" IS NULL OR char_length("note") <= 500)
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_alert_acknowledgements_alert_user"
  ON "public"."alert_acknowledgements" USING btree ("alert_id", "user_id");
CREATE INDEX IF NOT EXISTS "idx_alert_acknowledgements_user"
  ON "public"."alert_acknowledgements" USING btree ("user_id", "acknowledged_at" DESC);

-- 5.6 public.project_teams
CREATE TABLE IF NOT EXISTS "public"."project_teams" (
  "id" serial PRIMARY KEY NOT NULL,
  "owner_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "faculty_mentor_id" integer REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "title" text NOT NULL,
  "description" text NOT NULL,
  "required_skills" text[] NOT NULL DEFAULT ARRAY[]::text[],
  "department" text,
  "graduation_year" integer,
  "max_members" integer NOT NULL DEFAULT 4,
  "status" "public"."team_status" NOT NULL DEFAULT 'recruiting',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "chk_project_teams_max_members" CHECK ("max_members" >= 2 AND "max_members" <= 12),
  CONSTRAINT "chk_project_teams_text_bounds"
    CHECK (
      "title" = btrim("title") AND char_length("title") BETWEEN 3 AND 140
      AND char_length(btrim("description")) BETWEEN 10 AND 3000
      AND coalesce(array_length("required_skills", 1), 0) <= 15
    ),
  CONSTRAINT "chk_project_teams_target_bounds"
    CHECK (
      ("department" IS NULL OR ("department" = btrim("department") AND char_length("department") BETWEEN 1 AND 100))
      AND ("graduation_year" IS NULL OR ("graduation_year" >= 1950 AND "graduation_year" <= 2100))
    )
);

CREATE INDEX IF NOT EXISTS "idx_project_teams_status_created"
  ON "public"."project_teams" USING btree ("status", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_project_teams_department"
  ON "public"."project_teams" USING btree (lower("department"));
CREATE INDEX IF NOT EXISTS "idx_project_teams_owner"
  ON "public"."project_teams" USING btree ("owner_id");

-- 5.7 public.team_members
CREATE TABLE IF NOT EXISTS "public"."team_members" (
  "team_id" integer NOT NULL REFERENCES "public"."project_teams"("id") ON DELETE CASCADE,
  "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE CASCADE,
  "role" "public"."team_member_role" NOT NULL DEFAULT 'member',
  "joined_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "team_members_pkey" PRIMARY KEY ("team_id", "user_id")
);

CREATE INDEX IF NOT EXISTS "idx_team_members_user"
  ON "public"."team_members" USING btree ("user_id");

-- 5.8 public.team_applications
CREATE TABLE IF NOT EXISTS "public"."team_applications" (
  "id" serial PRIMARY KEY NOT NULL,
  "team_id" integer NOT NULL REFERENCES "public"."project_teams"("id") ON DELETE CASCADE,
  "applicant_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE CASCADE,
  "message" text NOT NULL,
  "skills" text[] NOT NULL DEFAULT ARRAY[]::text[],
  "status" "public"."team_application_status" NOT NULL DEFAULT 'pending',
  "reviewed_by_id" integer REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "reviewed_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "chk_team_applications_bounds"
    CHECK (
      char_length(btrim("message")) BETWEEN 5 AND 1500
      AND coalesce(array_length("skills", 1), 0) <= 15
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_team_applications_team_applicant"
  ON "public"."team_applications" USING btree ("team_id", "applicant_id");
CREATE INDEX IF NOT EXISTS "idx_team_applications_applicant"
  ON "public"."team_applications" USING btree ("applicant_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_team_applications_team_status"
  ON "public"."team_applications" USING btree ("team_id", "status");

-- 5.9 public.documents (metadata only; binaries separated in public.document_blobs)
CREATE TABLE IF NOT EXISTS "public"."documents" (
  "id" serial PRIMARY KEY NOT NULL,
  "uploaded_by_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "title" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "category" "public"."document_category" NOT NULL DEFAULT 'other',
  "original_filename" text NOT NULL,
  "mime_type" text NOT NULL,
  "size_bytes" integer NOT NULL,
  "sha256_hex" text NOT NULL,
  "target_department" text,
  "target_graduation_year" integer,
  "target_role" "public"."user_role",
  "community_id" integer REFERENCES "public"."communities"("id") ON DELETE SET NULL,
  "activity_id" integer REFERENCES "public"."activities"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "chk_documents_size_bytes" CHECK ("size_bytes" >= 1 AND "size_bytes" <= 5242880),
  CONSTRAINT "chk_documents_sha256_hex" CHECK ("sha256_hex" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "chk_documents_mime_allowlist"
    CHECK (
      "mime_type" IN (
        'application/pdf',
        'image/png',
        'image/jpeg',
        'image/webp',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'text/plain',
        'text/csv'
      )
    ),
  CONSTRAINT "chk_documents_text_bounds"
    CHECK (
      "title" = btrim("title") AND char_length("title") BETWEEN 2 AND 160
      AND char_length("description") <= 1000
      AND "original_filename" = btrim("original_filename")
      AND char_length("original_filename") BETWEEN 1 AND 200
    ),
  CONSTRAINT "chk_documents_target_bounds"
    CHECK (
      ("target_department" IS NULL OR ("target_department" = btrim("target_department") AND char_length("target_department") BETWEEN 1 AND 100))
      AND ("target_graduation_year" IS NULL OR ("target_graduation_year" >= 1950 AND "target_graduation_year" <= 2100))
    ),
  CONSTRAINT "chk_documents_target_role_valid"
    CHECK (
      "target_role" IS NULL
      OR "target_role" IN ('student', 'organizer', 'faculty', 'admin')
    )
);

CREATE INDEX IF NOT EXISTS "idx_documents_category_created"
  ON "public"."documents" USING btree ("category", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_documents_target_dept_year"
  ON "public"."documents" USING btree (lower("target_department"), "target_graduation_year");
CREATE INDEX IF NOT EXISTS "idx_documents_target_role"
  ON "public"."documents" USING btree ("target_role", "created_at" DESC)
  WHERE ("target_role" IS NOT NULL);
CREATE INDEX IF NOT EXISTS "idx_documents_community"
  ON "public"."documents" USING btree ("community_id")
  WHERE ("community_id" IS NOT NULL);
CREATE INDEX IF NOT EXISTS "idx_documents_activity"
  ON "public"."documents" USING btree ("activity_id")
  WHERE ("activity_id" IS NOT NULL);

-- 5.10 public.document_blobs (strict 5 MB bytea binary store)
CREATE TABLE IF NOT EXISTS "public"."document_blobs" (
  "document_id" integer PRIMARY KEY NOT NULL REFERENCES "public"."documents"("id") ON DELETE CASCADE,
  "data" bytea NOT NULL,
  CONSTRAINT "chk_document_blobs_size_bytes"
    CHECK (octet_length("data") >= 1 AND octet_length("data") <= 5242880)
);

-- 5.11 public.notifications (per-user notification inbox & archives)
CREATE TABLE IF NOT EXISTS "public"."notifications" (
  "id" serial PRIMARY KEY NOT NULL,
  "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE CASCADE,
  "type" "public"."notification_type" NOT NULL,
  "title" text NOT NULL,
  "title_te" text,
  "body" text NOT NULL,
  "body_te" text,
  "link_path" text,
  "source_type" text,
  "source_id" text,
  "read_at" timestamp with time zone,
  "archived_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "chk_notifications_text_bounds"
    CHECK (
      char_length(btrim("title")) BETWEEN 1 AND 180
      AND ("title_te" IS NULL OR char_length("title_te") <= 240)
      AND char_length(btrim("body")) BETWEEN 1 AND 1000
      AND ("body_te" IS NULL OR char_length("body_te") <= 1500)
      AND ("source_type" IS NULL OR char_length("source_type") <= 60)
      AND ("source_id" IS NULL OR char_length("source_id") <= 100)
    ),
  CONSTRAINT "chk_notifications_safe_link_path"
    CHECK (
      "link_path" IS NULL
      OR (
        "link_path" LIKE '/%'
        AND "link_path" NOT LIKE '//%'
        AND "link_path" NOT LIKE '/\%'
        AND char_length("link_path") <= 255
      )
    )
);

CREATE INDEX IF NOT EXISTS "idx_notifications_user_inbox"
  ON "public"."notifications" USING btree ("user_id", "archived_at", "read_at", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_notifications_user_type"
  ON "public"."notifications" USING btree ("user_id", "type", "created_at" DESC);

-- ---------------------------------------------------------------------------
-- 6. Strict existence-guarded updated_at triggers (reusing Phase 2A function)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_updated_fn_oid oid := to_regprocedure('public.campuspulse_phase2a_set_updated_at()');
  v_spec record;
  v_match record;
  v_found_on_expected boolean;
BEGIN
  FOR v_spec IN
    SELECT *
    FROM (VALUES
      ('trg_registrations_campuspulse_updated_at', 'public.registrations'::regclass, 'public.registrations'),
      ('trg_announcements_campuspulse_updated_at', 'public.announcements'::regclass, 'public.announcements'),
      ('trg_notices_campuspulse_updated_at', 'public.notices'::regclass, 'public.notices'),
      ('trg_emergency_alerts_campuspulse_updated_at', 'public.emergency_alerts'::regclass, 'public.emergency_alerts'),
      ('trg_project_teams_campuspulse_updated_at', 'public.project_teams'::regclass, 'public.project_teams'),
      ('trg_documents_campuspulse_updated_at', 'public.documents'::regclass, 'public.documents')
    ) AS specs(tg_name, rel_oid, rel_label)
  LOOP
    v_found_on_expected := false;

    FOR v_match IN
      SELECT t.tgrelid, t.tgrelid::regclass::text AS actual_table,
             t.tgenabled, t.tgtype, t.tgfoid, t.tgisinternal
      FROM pg_trigger t
      WHERE t.tgname = v_spec.tg_name
    LOOP
      IF v_match.tgrelid <> v_spec.rel_oid THEN
        RAISE EXCEPTION 'Trigger % exists on unexpected table % (expected %).',
          v_spec.tg_name, v_match.actual_table, v_spec.rel_label;
      END IF;
      v_found_on_expected := true;
      IF v_match.tgisinternal OR v_match.tgenabled <> 'O' OR v_match.tgtype <> 19 OR v_match.tgfoid <> v_updated_fn_oid THEN
        RAISE EXCEPTION 'Existing trigger % on % does not match expected configuration.',
          v_spec.tg_name, v_spec.rel_label;
      END IF;
    END LOOP;

    IF NOT v_found_on_expected THEN
      EXECUTE format(
        'CREATE TRIGGER %I BEFORE UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION "public"."campuspulse_phase2a_set_updated_at"()',
        v_spec.tg_name,
        v_spec.rel_label
      );
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 7. Conditional least-privilege Cloud SQL runtime grants (skipped on local Docker)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_seq text;
  v_tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_studio_app_user') THEN
    -- Standard CRUD tables
    FOREACH v_tbl IN ARRAY ARRAY[
      'announcements',
      'announcement_reads',
      'notices',
      'notice_acknowledgements',
      'emergency_alerts',
      'alert_acknowledgements',
      'project_teams',
      'team_members',
      'team_applications',
      'documents',
      'notifications'
    ] LOOP
      EXECUTE format(
        'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public".%I TO "ai_studio_app_user"',
        v_tbl
      );
    END LOOP;

    -- Binary blobs: SELECT, INSERT, DELETE only (immutable bytes once uploaded)
    GRANT SELECT, INSERT, DELETE ON TABLE "public"."document_blobs" TO "ai_studio_app_user";

    -- Sequence USAGE for serial IDs
    FOREACH v_tbl IN ARRAY ARRAY[
      'announcements',
      'notices',
      'emergency_alerts',
      'alert_acknowledgements',
      'project_teams',
      'team_applications',
      'documents',
      'notifications'
    ] LOOP
      v_seq := pg_get_serial_sequence('public.' || v_tbl, 'id');
      IF v_seq IS NOT NULL THEN
        EXECUTE format('GRANT USAGE ON SEQUENCE %s TO "ai_studio_app_user"', v_seq);
      END IF;
    END LOOP;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 8. Record migration ONLY after all statements and assertions succeed
-- ---------------------------------------------------------------------------
INSERT INTO "public"."schema_migrations" ("version")
VALUES ('0003_dev_duel_modules');

COMMIT;
