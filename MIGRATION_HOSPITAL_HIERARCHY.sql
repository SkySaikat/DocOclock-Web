-- ============================================================================
-- ARCHIVED LEGACY SQL — DO NOT RUN. Neutralized 2027-01-02 (PR 1 audit, finding 9).
-- The maintained schema/security history is supabase/migrations/ in timestamp
-- order (see supabase/migrations/README.md). This file is kept only as a
-- table-definition reference for scripts/test-database.mjs and
-- scripts/test-concurrent-booking.mjs, which extract the CREATE TABLE blocks
-- below; it must never be applied to a live database.
-- Original file also created blanket open policies and GRANT ALL on hospital_branches/hospital_sectors/chamber_requests plus column additions superseded by supabase/migrations. Only table definitions remain.
-- ============================================================================
DO $$ BEGIN RAISE EXCEPTION 'Archived legacy SQL (MIGRATION_HOSPITAL_HIERARCHY.sql). Do not run; use supabase/migrations.'; END $$;

-- Table definitions retained for the DB tests (extracted, never run as a script):

CREATE TABLE IF NOT EXISTS public.hospital_branches (
    id           UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
    hospital_id  UUID        NOT NULL REFERENCES public.hospitals(id) ON DELETE CASCADE,
    name         TEXT        NOT NULL,
    address      TEXT        NOT NULL,
    contact_info TEXT,
    manager_id   UUID        REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.hospital_sectors (
    id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
    hospital_id UUID        NOT NULL REFERENCES public.hospitals(id) ON DELETE CASCADE,
    branch_id   UUID        REFERENCES public.hospital_branches(id) ON DELETE CASCADE,
    name        TEXT        NOT NULL,
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.chamber_requests (
    id           UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
    doctor_id    UUID        NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    hospital_id  UUID        NOT NULL REFERENCES public.hospitals(id) ON DELETE CASCADE,
    branch_id    UUID        REFERENCES public.hospital_branches(id) ON DELETE SET NULL,
    sector_id    UUID        REFERENCES public.hospital_sectors(id)  ON DELETE SET NULL,
    proposed_fee NUMERIC     DEFAULT 0,
    status       TEXT        NOT NULL DEFAULT 'pending', -- pending | approved | rejected
    reviewed_by  UUID        REFERENCES public.profiles(id) ON DELETE SET NULL,
    reviewed_at  TIMESTAMPTZ,
    note         TEXT,
    created_at   TIMESTAMPTZ DEFAULT NOW()
);
