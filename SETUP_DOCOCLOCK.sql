-- ============================================================================
-- ARCHIVED LEGACY SQL — DO NOT RUN. Neutralized 2027-01-02 (PR 1 audit, finding 9).
-- The maintained schema/security history is supabase/migrations/ in timestamp
-- order (see supabase/migrations/README.md). This file is kept only as a
-- table-definition reference for scripts/test-database.mjs and
-- scripts/test-concurrent-booking.mjs, which extract the CREATE TABLE blocks
-- below; it must never be applied to a live database.
-- Original file also created blanket open RLS policies, granted ALL on every table to anon/authenticated, dropped all existing policies, and seeded accounts with published passwords. All of that has been removed; only the table definitions the DB tests extract remain.
-- ============================================================================
DO $$ BEGIN RAISE EXCEPTION 'Archived legacy SQL (SETUP_DOCOCLOCK.sql). Do not run; use supabase/migrations.'; END $$;

-- Table definitions retained for the DB tests (extracted, never run as a script):

CREATE TABLE IF NOT EXISTS public.profiles (
    id                  UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
    full_name           TEXT        NOT NULL,
    role                TEXT        NOT NULL DEFAULT 'PATIENT',
    registration_status TEXT        NOT NULL DEFAULT 'approved',
    password            TEXT,
    email               TEXT        UNIQUE,
    phone               TEXT        UNIQUE,
    bmdc_number         TEXT        UNIQUE,
    age                 INTEGER,
    gender              TEXT,
    relationship        TEXT        DEFAULT 'Self',
    specialty           TEXT,
    degrees             TEXT,
    image_url           TEXT,
    experience_years    INTEGER     DEFAULT 0,
    total_patients      INTEGER     DEFAULT 0,
    rating              NUMERIC     DEFAULT 5.0,
    about               TEXT,
    city                TEXT,
    branch_id           UUID,       -- set for BRANCH_MANAGER role
    created_at          TIMESTAMPTZ DEFAULT NOW(),
    updated_at          TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.hospitals (
    id              UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
    owner_id        UUID        REFERENCES public.profiles(id) ON DELETE RESTRICT,
    name            TEXT        NOT NULL,
    address         TEXT        NOT NULL,
    contact_info    TEXT,
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_at      TIMESTAMPTZ DEFAULT NOW()
);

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
    status       TEXT        NOT NULL DEFAULT 'pending',
    reviewed_by  UUID        REFERENCES public.profiles(id) ON DELETE SET NULL,
    reviewed_at  TIMESTAMPTZ,
    note         TEXT,
    created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.chambers (
    id                  UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
    doctor_id           UUID        REFERENCES public.profiles(id) ON DELETE CASCADE,
    hospital_name       TEXT        NOT NULL,
    address             TEXT        NOT NULL,
    consultation_fee    NUMERIC     NOT NULL DEFAULT 0,
    fee_report          NUMERIC     DEFAULT 0,
    daily_booking_limit INTEGER     DEFAULT 30,
    linked_hospital_id  UUID        REFERENCES public.hospitals(id) ON DELETE SET NULL,
    branch_id           UUID        REFERENCES public.hospital_branches(id) ON DELETE SET NULL,
    sector_id           UUID        REFERENCES public.hospital_sectors(id)  ON DELETE SET NULL,
    request_id          UUID        REFERENCES public.chamber_requests(id)  ON DELETE SET NULL,
    status              TEXT        NOT NULL DEFAULT 'active',
    created_at          TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.schedules (
    id              UUID    PRIMARY KEY DEFAULT uuid_generate_v4(),
    chamber_id      UUID    REFERENCES public.chambers(id) ON DELETE CASCADE,
    day_of_week     TEXT    NOT NULL,
    start_time      TEXT    NOT NULL,
    end_time        TEXT    NOT NULL,
    max_patients    INTEGER NOT NULL DEFAULT 20
);

CREATE TABLE IF NOT EXISTS public.appointments (
    id                      UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_id              TEXT        NOT NULL,
    patient_name            TEXT        NOT NULL,
    patient_phone           TEXT        NOT NULL,
    patient_age             INTEGER,
    patient_gender          TEXT,
    doctor_id               UUID        REFERENCES public.profiles(id) ON DELETE SET NULL,
    doctor_name             TEXT        NOT NULL,
    hospital_id             UUID        REFERENCES public.chambers(id) ON DELETE SET NULL,
    hospital_name           TEXT        NOT NULL,
    chamber_name            TEXT,
    chamber_location        TEXT,
    fee                     NUMERIC     DEFAULT 0,
    appointment_date        DATE        NOT NULL,
    appointment_time        TEXT        NOT NULL,
    status                  TEXT        NOT NULL DEFAULT 'waiting',
    serial_number           INTEGER     NOT NULL,
    is_reserved             BOOLEAN     DEFAULT FALSE,
    is_visible_to_patient   BOOLEAN     DEFAULT TRUE,
    category                TEXT        DEFAULT 'normal',
    has_prescription        BOOLEAN     DEFAULT FALSE,
    prescription_id         TEXT,
    cancelled_at            TIMESTAMPTZ,
    completed_at            TIMESTAMPTZ,
    arrival_time            TIMESTAMPTZ,
    consultation_start_time TIMESTAMPTZ,
    consultation_end_time   TIMESTAMPTZ,
    cancelled_by            TEXT,
    created_at              TIMESTAMPTZ DEFAULT NOW(),
    updated_at              TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.prescriptions (
    id                  TEXT        PRIMARY KEY,
    appointment_id      UUID        REFERENCES public.appointments(id) ON DELETE SET NULL,
    doctor_id           UUID        REFERENCES public.profiles(id) ON DELETE SET NULL,
    patient_id          TEXT,
    hospital_id         UUID        REFERENCES public.chambers(id) ON DELETE SET NULL,
    date                DATE        NOT NULL,
    diagnosis           TEXT,
    clinical_findings   TEXT,
    tests_recommended   TEXT,
    follow_up_date      DATE,
    notes               TEXT,
    created_at          TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.prescription_medicines (
    id                UUID    PRIMARY KEY DEFAULT uuid_generate_v4(),
    prescription_id   TEXT    REFERENCES public.prescriptions(id) ON DELETE CASCADE,
    name              TEXT    NOT NULL,
    dosage            TEXT    NOT NULL,
    duration_days     INTEGER NOT NULL,
    before_after_meal TEXT    NOT NULL,
    start_date        DATE    NOT NULL
);

CREATE TABLE IF NOT EXISTS public.queue_sessions (
    doctor_id           UUID        REFERENCES public.profiles(id) ON DELETE CASCADE,
    hospital_id         UUID        REFERENCES public.chambers(id) ON DELETE CASCADE,
    session_date        DATE        NOT NULL,
    is_doctor_arrived   BOOLEAN     DEFAULT FALSE,
    session_status      TEXT        DEFAULT 'NOT_STARTED',
    meta_status         TEXT        DEFAULT 'IDLE',
    delay_minutes       INTEGER     DEFAULT 0,
    delay_started_at    TIMESTAMPTZ,
    reserved_slots_count INTEGER    DEFAULT 0,
    note                TEXT,
    PRIMARY KEY (doctor_id, hospital_id, session_date)
);

CREATE TABLE IF NOT EXISTS public.doctor_hospitals (
    doctor_id   UUID        REFERENCES public.profiles(id) ON DELETE CASCADE,
    hospital_id UUID        REFERENCES public.hospitals(id) ON DELETE CASCADE,
    branch_id   UUID        REFERENCES public.hospital_branches(id) ON DELETE SET NULL,
    sector_id   UUID        REFERENCES public.hospital_sectors(id)  ON DELETE SET NULL,
    is_active   BOOLEAN     DEFAULT TRUE,
    joined_at   TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (doctor_id, hospital_id)
);

CREATE TABLE IF NOT EXISTS public.reviews (
    id              UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_id      UUID        REFERENCES public.profiles(id) ON DELETE CASCADE,
    doctor_id       UUID        REFERENCES public.profiles(id) ON DELETE CASCADE,
    appointment_id  UUID        REFERENCES public.appointments(id) ON DELETE SET NULL,
    rating          SMALLINT    NOT NULL CHECK (rating >= 1 AND rating <= 5),
    comment         TEXT,
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (patient_id, doctor_id, appointment_id)
);

CREATE TABLE IF NOT EXISTS public.medicines (
    id              UUID    PRIMARY KEY DEFAULT uuid_generate_v4(),
    name            TEXT    NOT NULL,
    generic_name    TEXT,
    category        TEXT    NOT NULL DEFAULT 'General',
    form            TEXT    NOT NULL DEFAULT 'Tablet',
    strength        TEXT,
    manufacturer    TEXT
);

CREATE TABLE IF NOT EXISTS public.user_medicines (
    id              UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_id      TEXT        NOT NULL,
    medicine_name   TEXT        NOT NULL,
    dosage          TEXT,
    duration_days   INTEGER,
    start_date      DATE,
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.email_otps (
    id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
    email       TEXT        NOT NULL,
    otp_code    TEXT        NOT NULL,
    expires_at  TIMESTAMPTZ NOT NULL,
    verified    BOOLEAN     DEFAULT FALSE,
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.login_attempts (
    identifier      TEXT        PRIMARY KEY,
    failed_attempts INTEGER     DEFAULT 0,
    lockout_until   TIMESTAMPTZ,
    last_attempt_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
    id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
    table_name  TEXT        NOT NULL,
    record_id   TEXT        NOT NULL,
    action      TEXT        NOT NULL,
    changed_by  TEXT,
    old_data    JSONB,
    new_data    JSONB,
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.system_settings (
    key     TEXT    PRIMARY KEY,
    value   JSONB   NOT NULL
);
