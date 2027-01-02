-- ============================================================================
-- ARCHIVED LEGACY SQL — DO NOT RUN. Neutralized 2027-01-02 (PR 1 audit, finding 9).
-- The maintained schema/security history is supabase/migrations/ in timestamp
-- order (see supabase/migrations/README.md). This file is kept only as a
-- table-definition reference for scripts/test-database.mjs and
-- scripts/test-concurrent-booking.mjs, which extract the CREATE TABLE blocks
-- below; it must never be applied to a live database.
-- Original file also created open write/read policies and GRANT ALL on blog_posts, open read on contact_messages, and deactivated hero banners. Only table definitions remain.
-- ============================================================================
DO $$ BEGIN RAISE EXCEPTION 'Archived legacy SQL (MIGRATION_REDESIGN.sql). Do not run; use supabase/migrations.'; END $$;

-- Table definitions retained for the DB tests (extracted, never run as a script):

CREATE TABLE IF NOT EXISTS public.blog_posts (
  id             UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  title          TEXT NOT NULL,
  slug           TEXT UNIQUE NOT NULL,
  excerpt        TEXT,
  cover_image_url TEXT,
  is_published   BOOLEAN DEFAULT true,
  published_at   TIMESTAMPTZ DEFAULT NOW(),
  created_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.contact_messages (
  id         UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name       TEXT NOT NULL,
  email      TEXT NOT NULL,
  message    TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
