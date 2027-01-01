# Database migrations

## Naming and order

- One file per change: `YYYYMMDDNNNN_short_description.sql`
  (e.g. `202701010005_provisioning_registration.sql`).
- Files apply in filename order. Never edit, rename, reorder or delete a
  migration that has been applied anywhere (staging or production) — add a
  new file with the next free number instead.
- Wrap each migration in `begin; … commit;` and end with
  `notify pgrst,'reload schema';` when functions/tables change shape.
- Parallel work: claim the next number in the PR description. If two branches
  take the same number, the later one renumbers before merge — numbers are
  ordering, not identity.

## Rules

- Schema and data rules live here, not in root-level `SETUP_DOCOCLOCK.sql` /
  `MIGRATION_*.sql` (legacy bootstrap history; do not add to them, and never
  run their seed/policy sections against production).
- New tables: enable RLS in the same migration, grant the minimum columns,
  and add policies scoped to the owning profile/hospital/branch.
- New RPCs: `security definer` with `set search_path=''`, check the actor
  inside the function, `revoke all … from public,anon` and grant only to
  `authenticated` or `service_role` as appropriate.
- Duplicate-sensitive writes (email, phone, BMDC, branch name) take a
  `pg_advisory_xact_lock` on the normalised value and raise a clear,
  user-safe message. Normalised unique indexes are added only after legacy
  duplicates are cleaned, so a migration never fails on historical data.
- No secrets, passwords or password hashes in migrations. Staff accounts are
  provisioned by email invitation (`hospital-account` Edge Function); the
  invitee sets their own password.

## Verify and apply

```bash
npm run test:db   # applies every migration to isolated PostgreSQL (PGlite)
                  # plus DB regression suites in scripts/test-*.mjs
```

Apply to staging first, run the app against staging (registration, invites,
branch manager sign-in), then apply to production and deploy any changed
Edge Functions in `supabase/functions/`. Record the applied filename and
date in the release note; the repo alone cannot prove what production has.
