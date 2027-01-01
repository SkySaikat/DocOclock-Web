# Contributing to DocO'Clock

## Workflow

1. Branch from `main` (`feature/…`, `fix/…`, `production-hardening`).
2. Make the smallest coherent change. Never commit directly to `main`.
3. Run `npm run check` (typecheck, tests, DB migration tests, build, SEO).
4. Open a pull request describing: what changed, why, migration/Edge Function
   steps required, and how it was verified. The repo owner reviews and merges.
5. Deploy order: apply migrations to staging → verify → apply to production →
   deploy Edge Functions → deploy frontend. Never deploy a frontend that
   depends on an unapplied migration.

## Rules

- **Secrets:** never commit `.env`, keys, passwords or patient data. Only
  `.env.example` (names, no values) is tracked. If a secret was ever
  committed, rotate it — deleting the file does not un-expose it.
- **Database:** new ordered files in `supabase/migrations/` only; never edit
  an applied migration. Every table has RLS; privileged writes go through
  `security definer` RPCs or Edge Functions with explicit role checks and
  audit-log entries. Browser code never hashes or stores passwords.
- **Fairness invariant:** online, phone and walk-in patients share one queue
  in serial order. The serial fee never buys queue-jumping; explicit staff
  priority requires a reason and notifies affected patients.
- **Honest UI:** never render 0/empty before data loads (skeleton or loading
  state), never show invented counts, ratings or experience. Unknown values
  display as “Not supplied” / “—”.
- **Tests:** add or extend vitest coverage for behaviour changes; DB behaviour
  changes need a regression in `scripts/test-database.mjs` or its helpers.
- **Destructive actions** (suspend, delete, password reset, reject) name the
  entity, state the effect, and require explicit confirmation.
