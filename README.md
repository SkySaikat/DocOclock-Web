# DocO'Clock

Less delay. More care. DocO'Clock is a Bangladesh doctor-chamber serial and
live-queue system: patients book a serial online, see how many patients are
ahead and the estimated wait, and arrive when their turn is near. Doctors run
the live queue and digital prescriptions; assistants run one blended
online / phone / walk-in list; hospitals manage their doctors, branches and
staff; a super admin verifies doctors and hospitals and controls pricing.

**Business model:** doctors pay no subscription. The first 5 online bookings
per patient are free; after that a ৳20 serial fee applies, separate from the
consultation fee — ৳10 to DocO'Clock, ৳10 to the chamber side (the assistant
named in the chamber agreement, paid on completed online visits). Walk-ins are
free and join the same fair queue behind booked patients; the fee never buys
queue-jumping. Paid booking stays disabled until merchant setup, approved
policies, support phone and business name are recorded by the super admin
(Settings → Serial Fee Pricing).

## Roles and registration

| Role           | How they join                                                                                 | Approved by                                                                                     |
| -------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Patient        | Google sign-in or email OTP in the app                                                        | Automatic (mobile verification required before paid/free serial use)                            |
| Doctor         | Apply at `/for-doctors` with BMDC number, specialty, chamber, schedule and fees               | Super admin, after BMDC/identity/chamber verification; login and listing blocked until approved |
| Hospital       | Register at `/hospitals/register`                                                             | Super admin approves the request, then provisions the hospital-admin account                    |
| Hospital admin | Invited by email by super admin (server-side provisioning)                                    | Super admin; replacing one suspends the previous                                                |
| Assistant      | Invited by email by their doctor, or by the hospital admin for a roster doctor                | Doctor approves hospital-created assistants before sign-in/queue access                         |
| Branch manager | Hospital admin creates the branch first (inline in Accounts if needed), then invites by email | Hospital admin                                                                                  |
| Super admin    | Seeded only — no public registration                                                          | Platform owner                                                                                  |

Nobody types a password for another person: staff accounts are email
invitations and each person sets their own password. Rejected/suspended
accounts get a distinct sign-in message (rejections include the reason).

## Stack

React 19 + Vite + TypeScript, Tailwind, Supabase (Postgres, Auth, RLS, Edge
Functions), Capacitor (Android), Netlify hosting.

## Local setup

```bash
npm ci
cp .env.example .env   # fill in your own Supabase project values; never commit .env
npm run dev
```

Required browser variables (see `.env.example`): `VITE_SUPABASE_URL`,
`VITE_SUPABASE_ANON_KEY`, `VITE_SITE_URL`. Server-only secrets (Supabase
service-role key, gateway credentials, `ALLOWED_ORIGINS`) live in Supabase
Edge Function secrets — never in `VITE_*` variables or the repo.

## Checks

```bash
npm run typecheck   # TypeScript
npm test            # vitest unit/component tests
npm run test:db     # applies every migration to isolated PostgreSQL (PGlite) + DB regressions
npm run build       # production build + SEO generation
npm run lint        # ESLint (legacy debt = warnings, counts in eslint.config.js)
npm run format:check # Prettier on the scoped file list in package.json
npm run check       # all of the above
```

CI (`.github/workflows/quality.yml`) runs typecheck, lint, format check,
tests, DB tests, the concurrent-booking race test, `npm audit`, build, SEO
checks and a gitleaks secret scan on every push and pull request.

## Database

Schema changes are ordered SQL files in `supabase/migrations/`
(`YYYYMMDDNNNN_description.sql`; see `supabase/migrations/README.md`). Never
edit an applied migration; add a new one. Apply to staging first, run `npm run test:db`, then apply to production
and deploy any changed Edge Functions in `supabase/functions/`. Root-level
`SETUP_DOCOCLOCK.sql` / `MIGRATION_*.sql` are legacy bootstrap history — new
work goes in `supabase/migrations/` only.

## Repository layout

- `views/` — route screens by role (`patient`, `doctor`, `assistant`,
  `hospital-admin`, `branch-manager`, `admin`, `marketing`)
- `components/` — shared UI by area; `hooks/` — data hooks; `utils/` — pure logic
- `storage.ts`, `AuthContext.tsx`, `supabase.ts` — data/auth layer
- `tests/` — vitest suites; `scripts/` — DB/race/SEO checks
- `docs/` — remediation and onboarding notes; `ARCHITECTURE.md` — system design

See `CONTRIBUTING.md` for the change workflow and `SECURITY.md` for secret
handling and vulnerability reporting.
