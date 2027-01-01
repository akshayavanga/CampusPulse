-- =============================================================================
-- CampusPulse Phase 2C: Club Approval Workflow & Community Posts
-- Migration file: drizzle/0004_communities_approval_and_posts.sql
--
-- EXECUTION MODEL:
--   * Strictly additive, Render-safe migration.
--   * ZERO DROP, TRUNCATE, DELETE, or destructive ALTER statements.
--   * Existing communities default to approval_status = 'approved' so zero live
--     clubs disappear after deployment.
--   * Safe execution (do NOT pass -1 / --single-transaction):
--       psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f drizzle/0004_communities_approval_and_posts.sql
-- =============================================================================

-- 0. Migration owner safety guard
DO $$
BEGIN
  IF current_user = 'ai_studio_app_user' THEN
    RAISE EXCEPTION 'Migration must run as the owner/migration role, not ai_studio_app_user.'
      USING ERRCODE = '42501';
  END IF;
END $$;

-- 1. Extend audit_action enum OUTSIDE transaction block
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'community.approved';
ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'community.rejected';

BEGIN;

-- 2. Verify prerequisite state & prevent duplicate recording
DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NULL THEN
    RAISE EXCEPTION 'Required table public.schema_migrations is missing.';
  END IF;

  IF to_regprocedure('public.campuspulse_phase2a_set_updated_at()') IS NULL THEN
    RAISE EXCEPTION 'Required trigger function public.campuspulse_phase2a_set_updated_at() is missing.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "public"."schema_migrations"
    WHERE "version" = '0004_communities_approval_and_posts'
  ) THEN
    RAISE EXCEPTION 'Migration 0004_communities_approval_and_posts is already applied.'
      USING ERRCODE = '23505';
  END IF;
END $$;

-- 3. New enum for club approval workflow
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'community_approval_status'
  ) THEN
    CREATE TYPE "public"."community_approval_status" AS ENUM ('pending', 'approved', 'rejected');
  END IF;
END $$;

-- 4. Additive approval columns on public.communities
ALTER TABLE "public"."communities"
  ADD COLUMN IF NOT EXISTS "approval_status" "public"."community_approval_status" NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS "reviewed_by_id" integer,
  ADD COLUMN IF NOT EXISTS "reviewed_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "review_note" text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'communities_reviewed_by_id_users_id_fk'
      AND conrelid = 'public.communities'::regclass
  ) THEN
    ALTER TABLE "public"."communities"
      ADD CONSTRAINT "communities_reviewed_by_id_users_id_fk"
      FOREIGN KEY ("reviewed_by_id") REFERENCES "public"."users"("id") ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_communities_review_note_length'
      AND conrelid = 'public.communities'::regclass
  ) THEN
    ALTER TABLE "public"."communities"
      ADD CONSTRAINT "chk_communities_review_note_length"
      CHECK ("review_note" IS NULL OR char_length("review_note") <= 500);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "idx_communities_approval_status"
  ON "public"."communities" USING btree ("approval_status", "is_active");

-- 5. New table: public.community_posts (club feed replacing WhatsApp club groups)
CREATE TABLE IF NOT EXISTS "public"."community_posts" (
  "id" serial PRIMARY KEY NOT NULL,
  "community_id" integer NOT NULL REFERENCES "public"."communities"("id") ON DELETE CASCADE,
  "author_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "title" text NOT NULL,
  "title_te" text,
  "body" text NOT NULL,
  "body_te" text,
  "is_pinned" boolean NOT NULL DEFAULT false,
  "archived_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "chk_community_posts_text_bounds"
    CHECK (
      "title" = btrim("title") AND char_length("title") BETWEEN 3 AND 160
      AND ("title_te" IS NULL OR char_length("title_te") <= 220)
      AND char_length(btrim("body")) BETWEEN 5 AND 5000
      AND ("body_te" IS NULL OR char_length("body_te") <= 6000)
    )
);

CREATE INDEX IF NOT EXISTS "idx_community_posts_community_feed"
  ON "public"."community_posts" USING btree ("community_id", "archived_at", "is_pinned" DESC, "created_at" DESC);

-- 6. updated_at trigger on community_posts
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_community_posts_campuspulse_updated_at'
      AND tgrelid = 'public.community_posts'::regclass
  ) THEN
    CREATE TRIGGER "trg_community_posts_campuspulse_updated_at"
      BEFORE UPDATE ON "public"."community_posts"
      FOR EACH ROW EXECUTE FUNCTION "public"."campuspulse_phase2a_set_updated_at"();
  END IF;
END $$;

-- 7. Conditional least-privilege Cloud SQL grants
DO $$
DECLARE
  v_seq text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_studio_app_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."community_posts" TO "ai_studio_app_user";
    v_seq := pg_get_serial_sequence('public.community_posts', 'id');
    IF v_seq IS NOT NULL THEN
      EXECUTE format('GRANT USAGE ON SEQUENCE %s TO "ai_studio_app_user"', v_seq);
    END IF;
  END IF;
END $$;

-- 8. Record migration
INSERT INTO "public"."schema_migrations" ("version")
VALUES ('0004_communities_approval_and_posts');

COMMIT;
