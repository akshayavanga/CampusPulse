-- =============================================================================
-- CampusPulse Phase 2A: Platform Safety, Audit Trail & Profile Management
-- Migration file: drizzle/0002_phase2a_safety_audit_profiles.sql
--
-- EXECUTION MODEL:
--   * Strictly transactional (BEGIN ... COMMIT). Any error or failed assertion
--     rolls back ALL statements atomically — zero partial state is possible.
--   * Strictly additive and idempotent.
--   * ZERO DROP, TRUNCATE, DELETE, UPDATE, or CREATE OR REPLACE statements.
--   * Does NOT modify or remove existing users (incl. admin), sessions,
--     auth_bootstrap_state, communities, memberships, activities, or registrations.
--
-- VERIFIED LIVE ROLE TOPOLOGY (inspected read-only):
--   * Migration/owner role:  ai_studio_admin (member of cloudsqlsuperuser; owns all 7 tables)
--   * Runtime app role:      ai_studio_app_user (NOT owner, NOT superuser, NOT createrole)
--   * IMPORTANT FINDING:     ai_studio_app_user inherits pg_read_all_data and
--                            pg_write_all_data. Therefore, per-table REVOKE
--                            UPDATE/DELETE alone CANNOT prevent mutation on
--                            public.audit_logs. True append-only enforcement is
--                            provided by the owner-owned BEFORE UPDATE/DELETE/TRUNCATE
--                            triggers below (which ai_studio_app_user cannot alter,
--                            disable, or drop).
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Migration owner safety guard (refuse to run as the runtime app role)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF current_user = 'ai_studio_app_user' THEN
    RAISE EXCEPTION 'Migration must run as the owner/migration role, not ai_studio_app_user.'
      USING ERRCODE = '42501';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Lightweight migration tracking table (only written at end of transaction)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "public"."schema_migrations" (
  "version" text PRIMARY KEY NOT NULL,
  "applied_at" timestamp with time zone NOT NULL DEFAULT now(),
  "applied_by" text NOT NULL DEFAULT current_user,
  CONSTRAINT "chk_schema_migrations_version_nonempty"
    CHECK (char_length(btrim("version")) >= 3)
);

-- Abort cleanly if this version is already recorded as applied
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "public"."schema_migrations"
    WHERE "version" = '0002_phase2a_safety_audit_profiles'
  ) THEN
    RAISE EXCEPTION 'Migration 0002_phase2a_safety_audit_profiles is already applied.'
      USING ERRCODE = '23505';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Audit action enum (append-only security & governance events)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'audit_action'
  ) THEN
    CREATE TYPE "public"."audit_action" AS ENUM (
      'user.registered',
      'user.login_succeeded',
      'user.login_failed',
      'user.logout',
      'user.profile_updated',
      'user.password_changed',
      'user.session_revoked',
      'admin.bootstrap_completed',
      'admin.role_updated',
      'admin.user_deactivated',
      'admin.user_reactivated',
      'admin.sessions_revoked'
    );
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Additive student/user profile fields on public.users
-- ---------------------------------------------------------------------------
ALTER TABLE "public"."users"
  ADD COLUMN IF NOT EXISTS "bio" text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "student_id" text,
  ADD COLUMN IF NOT EXISTS "interests" text[] NOT NULL DEFAULT ARRAY[]::text[];

-- Case-insensitive uniqueness on normalized student_id (excludes NULL)
CREATE UNIQUE INDEX IF NOT EXISTS "uq_users_student_id_lower"
  ON "public"."users" USING btree (lower("student_id"))
  WHERE "student_id" IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. Database-level validation constraints (aligned with Zod rules)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  -- users
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_users_email_normalized' AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE "public"."users"
      ADD CONSTRAINT "chk_users_email_normalized"
      CHECK ("email" = lower(btrim("email")) AND char_length("email") BETWEEN 3 AND 254);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_users_department_length' AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE "public"."users"
      ADD CONSTRAINT "chk_users_department_length"
      CHECK (
        "department" IS NULL OR (
          "department" = btrim("department")
          AND char_length("department") BETWEEN 1 AND 100
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_users_bio_length' AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE "public"."users"
      ADD CONSTRAINT "chk_users_bio_length"
      CHECK (char_length("bio") <= 500);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_users_student_id_normalized' AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE "public"."users"
      ADD CONSTRAINT "chk_users_student_id_normalized"
      CHECK (
        "student_id" IS NULL OR (
          "student_id" = upper(btrim("student_id"))
          AND char_length("student_id") BETWEEN 2 AND 40
          AND "student_id" !~ '\s{2,}'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_users_interests_limit' AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE "public"."users"
      ADD CONSTRAINT "chk_users_interests_limit"
      CHECK (coalesce(array_length("interests", 1), 0) <= 15);
  END IF;

  -- sessions
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_sessions_user_agent_length' AND conrelid = 'public.sessions'::regclass
  ) THEN
    ALTER TABLE "public"."sessions"
      ADD CONSTRAINT "chk_sessions_user_agent_length"
      CHECK ("user_agent" IS NULL OR char_length("user_agent") <= 255);
  END IF;

  -- communities (slug format, trimmed non-empty, max lengths matching Zod)
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_communities_slug_format' AND conrelid = 'public.communities'::regclass
  ) THEN
    ALTER TABLE "public"."communities"
      ADD CONSTRAINT "chk_communities_slug_format"
      CHECK (
        "slug" = lower(btrim("slug"))
        AND char_length("slug") BETWEEN 2 AND 80
        AND "slug" ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_communities_text_bounds' AND conrelid = 'public.communities'::regclass
  ) THEN
    ALTER TABLE "public"."communities"
      ADD CONSTRAINT "chk_communities_text_bounds"
      CHECK (
        "name" = btrim("name") AND char_length("name") BETWEEN 2 AND 120
        AND "category" = btrim("category") AND char_length("category") BETWEEN 2 AND 60
        AND char_length("description") <= 2000
      );
  END IF;

  -- activities (trimmed non-empty, max lengths matching Zod)
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_activities_text_bounds' AND conrelid = 'public.activities'::regclass
  ) THEN
    ALTER TABLE "public"."activities"
      ADD CONSTRAINT "chk_activities_text_bounds"
      CHECK (
        "title" = btrim("title") AND char_length("title") BETWEEN 2 AND 160
        AND "location" = btrim("location") AND char_length("location") BETWEEN 2 AND 160
        AND char_length("description") <= 5000
      );
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Append-only public.audit_logs table (ON DELETE RESTRICT preserves history)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "public"."audit_logs" (
  "id" serial PRIMARY KEY NOT NULL,
  "actor_user_id" integer REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "target_user_id" integer REFERENCES "public"."users"("id") ON DELETE RESTRICT,
  "action" "public"."audit_action" NOT NULL,
  "resource_type" text NOT NULL,
  "resource_id" text,
  "request_id" text,
  "ip_address" text,
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "chk_audit_logs_resource_type_bounds"
    CHECK ("resource_type" = btrim("resource_type") AND char_length("resource_type") BETWEEN 2 AND 60),
  CONSTRAINT "chk_audit_logs_resource_id_length"
    CHECK ("resource_id" IS NULL OR char_length("resource_id") <= 100),
  CONSTRAINT "chk_audit_logs_request_id_length"
    CHECK ("request_id" IS NULL OR char_length("request_id") <= 64),
  CONSTRAINT "chk_audit_logs_ip_address_length"
    CHECK ("ip_address" IS NULL OR char_length("ip_address") <= 64),
  CONSTRAINT "chk_audit_logs_metadata_object"
    CHECK (jsonb_typeof("metadata") = 'object')
);

-- Verify ownership: runtime app role must NOT own public.audit_logs
DO $$
DECLARE
  v_owner text;
BEGIN
  SELECT tableowner INTO v_owner
  FROM pg_tables
  WHERE schemaname = 'public' AND tablename = 'audit_logs';

  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'Expected table public.audit_logs does not exist.';
  END IF;

  IF v_owner = 'ai_studio_app_user' THEN
    RAISE EXCEPTION 'Security violation: ai_studio_app_user must NOT own public.audit_logs.'
      USING ERRCODE = '42501';
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "idx_audit_logs_created_at"
  ON "public"."audit_logs" USING btree ("created_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_audit_logs_action_created"
  ON "public"."audit_logs" USING btree ("action", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_audit_logs_actor"
  ON "public"."audit_logs" USING btree ("actor_user_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_audit_logs_target"
  ON "public"."audit_logs" USING btree ("target_user_id", "created_at" DESC);

-- ---------------------------------------------------------------------------
-- 6. Uniquely named Phase 2A trigger functions
--    Verify exact identity, signature, return type, language, security definer
--    flag, and normalized body if a matching name already exists.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_fn_oid oid;
  v_ret_type text;
  v_lang text;
  v_arg_count smallint;
  v_secdef boolean;
  v_norm_src text;
  v_expected_updated_src text := 'beginnew.updated_at=now();returnnew;end;';
  v_expected_audit_src text := 'beginraiseexception''public.audit_logsisappend-only;%isprohibited.'',tg_opusingerrcode=''42501'';end;';
BEGIN
  -- Function 1: public.campuspulse_phase2a_set_updated_at()
  SELECT p.oid, pg_get_function_result(p.oid), l.lanname, p.pronargs, p.prosecdef,
         lower(regexp_replace(p.prosrc, '\s+', '', 'g'))
    INTO v_fn_oid, v_ret_type, v_lang, v_arg_count, v_secdef, v_norm_src
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  JOIN pg_language l ON l.oid = p.prolang
  WHERE n.nspname = 'public'
    AND p.proname = 'campuspulse_phase2a_set_updated_at'
    AND p.proargtypes = ''::oidvector;

  IF v_fn_oid IS NULL THEN
    -- Ensure no colliding overload with different arg signature exists
    IF EXISTS (
      SELECT 1 FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname = 'campuspulse_phase2a_set_updated_at'
    ) THEN
      RAISE EXCEPTION 'Function public.campuspulse_phase2a_set_updated_at exists with an unexpected signature.';
    END IF;

    EXECUTE $fn$
      CREATE FUNCTION "public"."campuspulse_phase2a_set_updated_at"()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $body$
      BEGIN
        NEW.updated_at = now();
        RETURN NEW;
      END;
      $body$;
    $fn$;
  ELSE
    IF v_ret_type <> 'trigger'
       OR v_lang <> 'plpgsql'
       OR v_arg_count <> 0
       OR v_secdef <> false
       OR v_norm_src <> v_expected_updated_src THEN
      RAISE EXCEPTION 'Existing function public.campuspulse_phase2a_set_updated_at() does not match expected definition.';
    END IF;
  END IF;

  -- Reset variables before checking Function 2
  v_fn_oid := NULL;

  -- Function 2: public.campuspulse_phase2a_prevent_audit_mutation()
  SELECT p.oid, pg_get_function_result(p.oid), l.lanname, p.pronargs, p.prosecdef,
         lower(regexp_replace(p.prosrc, '\s+', '', 'g'))
    INTO v_fn_oid, v_ret_type, v_lang, v_arg_count, v_secdef, v_norm_src
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  JOIN pg_language l ON l.oid = p.prolang
  WHERE n.nspname = 'public'
    AND p.proname = 'campuspulse_phase2a_prevent_audit_mutation'
    AND p.proargtypes = ''::oidvector;

  IF v_fn_oid IS NULL THEN
    IF EXISTS (
      SELECT 1 FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname = 'campuspulse_phase2a_prevent_audit_mutation'
    ) THEN
      RAISE EXCEPTION 'Function public.campuspulse_phase2a_prevent_audit_mutation exists with an unexpected signature.';
    END IF;

    EXECUTE $fn$
      CREATE FUNCTION "public"."campuspulse_phase2a_prevent_audit_mutation"()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $body$
      BEGIN
        RAISE EXCEPTION 'public.audit_logs is append-only; % is prohibited.', TG_OP
          USING ERRCODE = '42501';
      END;
      $body$;
    $fn$;
  ELSE
    IF v_ret_type <> 'trigger'
       OR v_lang <> 'plpgsql'
       OR v_arg_count <> 0
       OR v_secdef <> false
       OR v_norm_src <> v_expected_audit_src THEN
      RAISE EXCEPTION 'Existing function public.campuspulse_phase2a_prevent_audit_mutation() does not match expected definition.';
    END IF;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 7. Strict existence-guarded triggers (pg_trigger — ZERO DROP TRIGGER)
--    Searches pg_trigger by tgname across ALL tables (no initial tgrelid filter):
--      * If the name exists on ANY unexpected table, abort the transaction.
--      * If it exists on the expected table, verify exact configuration:
--          - non-internal (NOT tgisinternal)
--          - enabled state (tgenabled = 'O')
--          - exact timing, events, and row/statement level (tgtype bitmask):
--              19 = ROW(1) | BEFORE(2) | UPDATE(16)
--              27 = ROW(1) | BEFORE(2) | DELETE(8) | UPDATE(16)
--              34 = STATEMENT(0) | BEFORE(2) | TRUNCATE(32)
--          - exact referenced function OID (tgfoid)
--      * If it does not exist anywhere, create it.
--      * All unrelated triggers are preserved untouched.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_updated_fn_oid oid := to_regprocedure('public.campuspulse_phase2a_set_updated_at()');
  v_audit_fn_oid oid := to_regprocedure('public.campuspulse_phase2a_prevent_audit_mutation()');
  v_spec record;
  v_match record;
  v_found_on_expected boolean;
  v_create_sql text;
BEGIN
  IF v_updated_fn_oid IS NULL OR v_audit_fn_oid IS NULL THEN
    RAISE EXCEPTION 'Required Phase 2A trigger functions are missing prior to trigger creation.';
  END IF;

  FOR v_spec IN
    SELECT *
    FROM (VALUES
      (
        'trg_users_campuspulse_updated_at',
        'public.users'::regclass,
        'public.users',
        19::smallint,
        v_updated_fn_oid,
        'BEFORE UPDATE ON "public"."users" FOR EACH ROW EXECUTE FUNCTION "public"."campuspulse_phase2a_set_updated_at"()'
      ),
      (
        'trg_communities_campuspulse_updated_at',
        'public.communities'::regclass,
        'public.communities',
        19::smallint,
        v_updated_fn_oid,
        'BEFORE UPDATE ON "public"."communities" FOR EACH ROW EXECUTE FUNCTION "public"."campuspulse_phase2a_set_updated_at"()'
      ),
      (
        'trg_activities_campuspulse_updated_at',
        'public.activities'::regclass,
        'public.activities',
        19::smallint,
        v_updated_fn_oid,
        'BEFORE UPDATE ON "public"."activities" FOR EACH ROW EXECUTE FUNCTION "public"."campuspulse_phase2a_set_updated_at"()'
      ),
      (
        'trg_audit_logs_prevent_mutation',
        'public.audit_logs'::regclass,
        'public.audit_logs',
        27::smallint,
        v_audit_fn_oid,
        'BEFORE UPDATE OR DELETE ON "public"."audit_logs" FOR EACH ROW EXECUTE FUNCTION "public"."campuspulse_phase2a_prevent_audit_mutation"()'
      ),
      (
        'trg_audit_logs_prevent_truncate',
        'public.audit_logs'::regclass,
        'public.audit_logs',
        34::smallint,
        v_audit_fn_oid,
        'BEFORE TRUNCATE ON "public"."audit_logs" FOR EACH STATEMENT EXECUTE FUNCTION "public"."campuspulse_phase2a_prevent_audit_mutation"()'
      )
    ) AS specs(tg_name, rel_oid, rel_label, expected_tgtype, expected_foid, ddl_clause)
  LOOP
    v_found_on_expected := false;

    -- Search across ALL tables in pg_trigger by name without filtering by tgrelid first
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

      IF v_match.tgisinternal THEN
        RAISE EXCEPTION 'Trigger % on % is marked internal (unexpected).',
          v_spec.tg_name, v_spec.rel_label;
      END IF;
      IF v_match.tgenabled <> 'O' THEN
        RAISE EXCEPTION 'Trigger % on % has unexpected enabled state % (expected O).',
          v_spec.tg_name, v_spec.rel_label, v_match.tgenabled;
      END IF;
      IF v_match.tgtype <> v_spec.expected_tgtype THEN
        RAISE EXCEPTION 'Trigger % on % has unexpected tgtype % (expected %).',
          v_spec.tg_name, v_spec.rel_label, v_match.tgtype, v_spec.expected_tgtype;
      END IF;
      IF v_match.tgfoid <> v_spec.expected_foid THEN
        RAISE EXCEPTION 'Trigger % on % references unexpected function OID % (expected %).',
          v_spec.tg_name, v_spec.rel_label, v_match.tgfoid, v_spec.expected_foid;
      END IF;
    END LOOP;

    IF NOT v_found_on_expected THEN
      v_create_sql := format('CREATE TRIGGER %I %s', v_spec.tg_name, v_spec.ddl_clause);
      EXECUTE v_create_sql;
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 8. Minimum-privilege grants & verified dynamic sequence lookup
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_seq_name text;
  v_seq_owner text;
  v_seq_schema text;
  v_seq_rel text;
BEGIN
  -- Dynamically resolve and verify the sequence bound to public.audit_logs.id
  v_seq_name := pg_get_serial_sequence('public.audit_logs', 'id');

  IF v_seq_name IS NULL THEN
    RAISE EXCEPTION 'Expected serial sequence for public.audit_logs.id was not found.';
  END IF;

  SELECT n.nspname, c.relname, pg_get_userbyid(c.relowner)
    INTO v_seq_schema, v_seq_rel, v_seq_owner
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.oid = v_seq_name::regclass AND c.relkind = 'S';

  IF v_seq_schema IS NULL OR v_seq_rel IS NULL THEN
    RAISE EXCEPTION 'Resolved sequence % is not a valid sequence object.', v_seq_name;
  END IF;

  IF v_seq_owner = 'ai_studio_app_user' THEN
    RAISE EXCEPTION 'Security violation: ai_studio_app_user must NOT own sequence %.', v_seq_name
      USING ERRCODE = '42501';
  END IF;

  -- Direct defense-in-depth privilege tightening on table & sequence.
  -- NOTE: ai_studio_app_user inherits pg_write_all_data in this managed Cloud SQL
  -- environment, so direct REVOKE alone does NOT remove inherited UPDATE/DELETE;
  -- the triggers in Section 7 are the enforceable append-only barrier.
  REVOKE ALL ON TABLE "public"."audit_logs" FROM PUBLIC;
  EXECUTE format('REVOKE ALL ON SEQUENCE %I.%I FROM PUBLIC', v_seq_schema, v_seq_rel);

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_studio_app_user') THEN
    GRANT SELECT, INSERT ON TABLE "public"."audit_logs" TO "ai_studio_app_user";
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "public"."audit_logs" FROM "ai_studio_app_user";

    -- Minimum privilege required for INSERT nextval() on the resolved sequence
    EXECUTE format(
      'GRANT USAGE ON SEQUENCE %I.%I TO %I',
      v_seq_schema, v_seq_rel, 'ai_studio_app_user'
    );
    EXECUTE format(
      'REVOKE UPDATE, SELECT ON SEQUENCE %I.%I FROM %I',
      v_seq_schema, v_seq_rel, 'ai_studio_app_user'
    );
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 9. Restrict schema_migrations writes to owner/migration role
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  REVOKE ALL ON TABLE "public"."schema_migrations" FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_studio_app_user') THEN
    GRANT SELECT ON TABLE "public"."schema_migrations" TO "ai_studio_app_user";
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE "public"."schema_migrations" FROM "ai_studio_app_user";
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 10. Record migration ONLY after all statements and assertions succeed
-- ---------------------------------------------------------------------------
INSERT INTO "public"."schema_migrations" ("version")
VALUES ('0002_phase2a_safety_audit_profiles');

COMMIT;
