-- =============================================================================
-- CampusPulse Phase 0: Core Baseline Schema (pre-0001)
-- Migration file: drizzle/0000_phase0_baseline.sql
--
-- Creates ONLY the 4 base enums and 5 base tables that 0001_phase1_auth.sql
-- expects to exist on a fresh empty PostgreSQL database.
--
-- SAFETY:
--   * ZERO DROP, TRUNCATE, DELETE, or destructive ALTER statements.
--   * Wrapped in BEGIN ... COMMIT (atomic rollback on any error).
--   * Skips safely via IF NOT EXISTS guards if base tables already exist.
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'user_role'
  ) THEN
    CREATE TYPE "public"."user_role" AS ENUM ('student', 'organizer', 'admin');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'membership_role'
  ) THEN
    CREATE TYPE "public"."membership_role" AS ENUM ('member', 'moderator', 'lead');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'activity_status'
  ) THEN
    CREATE TYPE "public"."activity_status" AS ENUM ('draft', 'published', 'cancelled', 'completed');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'registration_status'
  ) THEN
    CREATE TYPE "public"."registration_status" AS ENUM ('registered', 'waitlisted', 'cancelled', 'attended');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "public"."users" (
  "id" serial PRIMARY KEY NOT NULL,
  "email" text NOT NULL,
  "full_name" text NOT NULL,
  "department" text,
  "graduation_year" integer,
  "password_hash" text NOT NULL,
  "role" "public"."user_role" NOT NULL DEFAULT 'student',
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "users_email_unique" UNIQUE ("email")
);

CREATE INDEX IF NOT EXISTS "idx_users_role" ON "public"."users" USING btree ("role");
CREATE INDEX IF NOT EXISTS "idx_users_department" ON "public"."users" USING btree ("department");

CREATE TABLE IF NOT EXISTS "public"."communities" (
  "id" serial PRIMARY KEY NOT NULL,
  "slug" text NOT NULL,
  "name" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "category" text NOT NULL,
  "is_public" boolean NOT NULL DEFAULT true,
  "created_by_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "communities_slug_unique" UNIQUE ("slug")
);

CREATE INDEX IF NOT EXISTS "idx_communities_category" ON "public"."communities" USING btree ("category");
CREATE INDEX IF NOT EXISTS "idx_communities_created_by" ON "public"."communities" USING btree ("created_by_id");

CREATE TABLE IF NOT EXISTS "public"."memberships" (
  "id" serial PRIMARY KEY NOT NULL,
  "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE CASCADE,
  "community_id" integer NOT NULL REFERENCES "public"."communities"("id") ON DELETE CASCADE,
  "role" "public"."membership_role" NOT NULL DEFAULT 'member',
  "joined_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_memberships_user_community"
  ON "public"."memberships" USING btree ("user_id", "community_id");
CREATE INDEX IF NOT EXISTS "idx_memberships_community"
  ON "public"."memberships" USING btree ("community_id");

CREATE TABLE IF NOT EXISTS "public"."activities" (
  "id" serial PRIMARY KEY NOT NULL,
  "community_id" integer NOT NULL REFERENCES "public"."communities"("id") ON DELETE CASCADE,
  "created_by_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "title" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "location" text NOT NULL,
  "starts_at" timestamp with time zone NOT NULL,
  "ends_at" timestamp with time zone NOT NULL,
  "capacity" integer,
  "status" "public"."activity_status" NOT NULL DEFAULT 'draft',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "chk_activities_time_range" CHECK ("ends_at" > "starts_at"),
  CONSTRAINT "chk_activities_capacity_positive" CHECK ("capacity" IS NULL OR "capacity" > 0)
);

CREATE INDEX IF NOT EXISTS "idx_activities_community_status"
  ON "public"."activities" USING btree ("community_id", "status");
CREATE INDEX IF NOT EXISTS "idx_activities_starts_at"
  ON "public"."activities" USING btree ("starts_at");

CREATE TABLE IF NOT EXISTS "public"."registrations" (
  "id" serial PRIMARY KEY NOT NULL,
  "activity_id" integer NOT NULL REFERENCES "public"."activities"("id") ON DELETE CASCADE,
  "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE CASCADE,
  "status" "public"."registration_status" NOT NULL DEFAULT 'registered',
  "registered_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_registrations_activity_user"
  ON "public"."registrations" USING btree ("activity_id", "user_id");
CREATE INDEX IF NOT EXISTS "idx_registrations_activity_status"
  ON "public"."registrations" USING btree ("activity_id", "status");
CREATE INDEX IF NOT EXISTS "idx_registrations_user"
  ON "public"."registrations" USING btree ("user_id");

COMMIT;
