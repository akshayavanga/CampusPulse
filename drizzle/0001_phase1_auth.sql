-- CampusPulse Phase 1: Custom Authentication (Strictly Additive Migration)
-- Verified baseline: users (0), communities (0), memberships (0), activities (0), registrations (0).
-- Existing user_role values ('student', 'organizer', 'admin') and all records are preserved.
-- Safety guarantee: NO DROP, TRUNCATE, DELETE, or table overwrite statements.

-- 1. Extend user_role enum with 'faculty' while retaining 'organizer'
ALTER TYPE "public"."user_role" ADD VALUE IF NOT EXISTS 'faculty';

-- 2. Additive hardening on users table
ALTER TABLE "public"."users"
  ADD COLUMN IF NOT EXISTS "last_login_at" timestamp with time zone;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "public"."users" WHERE "password_hash" IS NULL) THEN
    ALTER TABLE "public"."users" ALTER COLUMN "password_hash" SET NOT NULL;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_users_email_lower"
  ON "public"."users" USING btree (lower("email"));

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_full_name_length') THEN
    ALTER TABLE "public"."users"
      ADD CONSTRAINT "chk_users_full_name_length" CHECK (char_length(btrim("full_name")) >= 2);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_graduation_year_range') THEN
    ALTER TABLE "public"."users"
      ADD CONSTRAINT "chk_users_graduation_year_range"
      CHECK ("graduation_year" IS NULL OR ("graduation_year" >= 1950 AND "graduation_year" <= 2100));
  END IF;
END $$;

-- 3. Create sessions table (stores SHA-256 hex digest of opaque 256-bit Bearer token only)
CREATE TABLE IF NOT EXISTS "public"."sessions" (
  "id" serial PRIMARY KEY NOT NULL,
  "user_id" integer NOT NULL,
  "token_hash" text NOT NULL,
  "user_agent" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "revoked_at" timestamp with time zone,
  CONSTRAINT "sessions_token_hash_unique" UNIQUE("token_hash"),
  CONSTRAINT "sessions_user_id_users_id_fk"
    FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade,
  CONSTRAINT "chk_sessions_expiry_after_creation" CHECK ("expires_at" > "created_at")
);

CREATE INDEX IF NOT EXISTS "idx_sessions_user_id"
  ON "public"."sessions" USING btree ("user_id");

CREATE INDEX IF NOT EXISTS "idx_sessions_user_expires"
  ON "public"."sessions" USING btree ("user_id", "expires_at");

-- 4. Create singleton auth_bootstrap_state table (permanent one-time admin bootstrap lock)
CREATE TABLE IF NOT EXISTS "public"."auth_bootstrap_state" (
  "id" integer PRIMARY KEY NOT NULL,
  "completed_at" timestamp with time zone DEFAULT now() NOT NULL,
  "admin_user_id" integer NOT NULL,
  CONSTRAINT "auth_bootstrap_state_admin_user_id_users_id_fk"
    FOREIGN KEY ("admin_user_id") REFERENCES "public"."users"("id") ON DELETE restrict,
  CONSTRAINT "chk_auth_bootstrap_singleton" CHECK ("id" = 1)
);
