-- ============================================================================
-- ARCHIVED LEGACY SQL — DO NOT RUN. Neutralized 2027-01-02 (PR 1 audit, finding 9).
-- The maintained schema/security history is supabase/migrations/ in timestamp
-- order (see supabase/migrations/README.md). This file is kept only as a
-- table-definition reference for scripts/test-database.mjs and
-- scripts/test-concurrent-booking.mjs, which extract the CREATE TABLE blocks
-- below; it must never be applied to a live database.
-- Original file also seeded the theme row and created a public-read policy/grant; the maintained policy lives in supabase/migrations/202612140001_security_and_booking.sql. Only the table definition remains.
-- ============================================================================
DO $$ BEGIN RAISE EXCEPTION 'Archived legacy SQL (MIGRATION_THEME_SETTINGS.sql). Do not run; use supabase/migrations.'; END $$;

-- Table definitions retained for the DB tests (extracted, never run as a script):

CREATE TABLE IF NOT EXISTS public.theme_settings (
    id               SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1), -- singleton row
    primary_color    TEXT NOT NULL DEFAULT '#0ca768',
    secondary_color  TEXT NOT NULL DEFAULT '#03402a',
    background_color TEXT NOT NULL DEFAULT '#f5f7f6',
    updated_by       UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_at       TIMESTAMPTZ DEFAULT NOW()
);
