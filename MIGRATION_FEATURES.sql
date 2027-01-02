-- ============================================================================
-- ARCHIVED LEGACY SQL — DO NOT RUN. Neutralized 2027-01-02 (PR 1 audit, finding 9).
-- The maintained schema/security history is supabase/migrations/ in timestamp
-- order (see supabase/migrations/README.md). This file is kept only as a
-- table-definition reference for scripts/test-database.mjs and
-- scripts/test-concurrent-booking.mjs, which extract the CREATE TABLE blocks
-- below; it must never be applied to a live database.
-- Original file also created open read/write policies and GRANT ALL on doctor_reviews/hero_banners/notifications, public storage buckets with open upload/update/delete policies, and profile/chamber/appointment/medicine column additions (superseded by supabase/migrations). Only table definitions remain.
-- ============================================================================
DO $$ BEGIN RAISE EXCEPTION 'Archived legacy SQL (MIGRATION_FEATURES.sql). Do not run; use supabase/migrations.'; END $$;

-- Table definitions retained for the DB tests (extracted, never run as a script):

CREATE TABLE IF NOT EXISTS public.doctor_reviews (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  patient_id  UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  patient_name TEXT NOT NULL,
  rating      NUMERIC(2,1) NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment     TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (doctor_id, patient_id)   -- one review per patient per doctor
);

CREATE TABLE IF NOT EXISTS public.hero_banners (
  id             UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  desktop_image_url TEXT NOT NULL,
  mobile_image_url  TEXT,           -- falls back to desktop_image_url if null
  title          TEXT,
  subtitle       TEXT,
  sort_order     INT DEFAULT 0,
  is_active      BOOLEAN DEFAULT true,
  created_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id           UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  recipient_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  body         TEXT,
  type         TEXT NOT NULL DEFAULT 'system',
  -- type values: appointment_booked | delay_alert | approval_status | prescription_ready | review_received | system
  is_read      BOOLEAN DEFAULT false,
  link         TEXT,          -- navigation path to open on click
  metadata     JSONB,         -- { appointment_id, doctor_id, etc. }
  created_at   TIMESTAMPTZ DEFAULT NOW()
);
