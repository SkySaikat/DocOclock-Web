# DocO'Clock architecture (actual system, 1 Jan 2027)

This replaces the earlier specification, which described a system that was
never built (React Query/Zustand/React Router, a Node/Express-or-Go API
gateway, Redis, S3, SMS/WhatsApp gateways, microservices, Kubernetes).
None of that exists. What follows is the shipped system; verify against the
code before relying on any detail.

## Shape

A single-page React app talking directly to Supabase. There is no custom
API server in production (`server/emailServer.cjs` is a local/dev helper).

- **Frontend:** React 19 + TypeScript + Vite + Tailwind, in the repo root
  (`App.tsx`, `views/`, `components/`, `hooks/`, `utils/`, `storage.ts`,
  `AuthContext.tsx`). State is React context/hooks; routing is manual
  history-based role routing (`utils/routes.ts`, `App.tsx`), not React
  Router. Capacitor wraps the same build for Android. Hosted on Netlify.
- **Backend:** Supabase — Postgres with row-level security, Supabase Auth,
  Storage (avatars, doctor ID photos) and Deno Edge Functions
  (`supabase/functions/`: `auth-bridge`, `hospital-account`, `send-otp`,
  `serial-checkout`, `serial-payment-ipn`, `generate-prescription`,
  `generate-image`, `update-location`, `update-theme`).
- **Authorisation:** RLS policies + `security definer` RPCs are the real
  boundary. Client role state (`ProtectedRoute`, `useRoleGuard`) is UX only.
  Private records (prescriptions, notifications, profiles) are scoped to
  the owning profile; hospital data to the hospital owner; branch-manager
  workspace data to their branch (`hospital_workspace` RPC).

## Roles and registration

| Role                         | Joins by                                                                          | Gate before sign-in                                                                                                                                                                         |
| ---------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Patient                      | Google or email OTP, then `complete_registration`                                 | Automatic; duplicate phone/email rejected                                                                                                                                                   |
| Doctor (self-apply)          | `/for-doctors`: email OTP, BMDC, specialty, ID photo, first chamber/schedule/fees | `pending` until super-admin BMDC verification (`verify_doctor`, evidence + agreement references); chamber stays `pending`/unbookable until then; rejection stores a reason shown at sign-in |
| Doctor (hospital-created)    | Hospital admin email invitation                                                   | `pending`, same verification gate; duplicate BMDC/email rejected                                                                                                                            |
| Hospital                     | `/hospitals/register` request                                                     | Super-admin approve/reject with reason, then hospital-admin invite                                                                                                                          |
| Hospital admin               | Super-admin email invitation                                                      | Replacing one suspends the previous admin                                                                                                                                                   |
| Assistant (doctor's own)     | Doctor email invitation                                                           | Approved on creation, doctor-chosen permissions                                                                                                                                             |
| Assistant (hospital-created) | Hospital admin email invitation                                                   | `pending` until the linked doctor approves                                                                                                                                                  |
| Branch manager               | Hospital admin creates branch first, then email invitation for that branch        | Replacing one suspends the previous manager; workspace scoped to that branch                                                                                                                |
| Super admin                  | Seeded only                                                                       | —                                                                                                                                                                                           |

Nobody types a password for another person. Staff provisioning goes through
the `hospital-account` Edge Function, which checks permission via RPC,
sends a Supabase invite email, and finalises the profile by RPC; the invitee
sets their own password on `/reset-password` (invite and recovery links).
`registration_status` is `pending | approved | rejected | suspended`, and
sign-in (`auth-bridge` + `AuthContext`) gives a distinct message per status.

## Core flows

- **Serials/queue:** server-side assignment (advisory-locked, never reused,
  idempotent request IDs), walk-ins join the queue tail in the same list,
  elapsed-session expiry. Booking RPCs reject unverified doctors and
  inactive chambers.
- **Serial fee:** first 5 online bookings per patient free, then ৳20
  (৳10 platform / ৳10 chamber side), separate from the consultation fee;
  walk-ins free. Paid booking stays disabled until merchant/policy/support
  gates are recorded in super-admin pricing settings.
- **Prescriptions:** doctor/patient-only RLS, empty-prescription block on
  client and server.
- **Notifications:** recipient-scoped RLS; created server-side by RPCs.

## Data and migrations

Postgres schema evolves only through ordered files in
`supabase/migrations/` (see its README for naming/order/rules). Root-level
`SETUP_DOCOCLOCK.sql` / `MIGRATION_*.sql` are legacy bootstrap history —
their seed accounts and open policies must never run against production.
`npm run test:db` applies every migration to isolated PostgreSQL (PGlite)
and runs the DB regression suites.

## Checks and CI

`npm run typecheck`, `npm run lint` (ESLint flat config; legacy debt is
warnings with counts in `eslint.config.js`), `npm run format:check`
(Prettier, scoped file list in `package.json` until the legacy tree is
formatted), `npm test` (vitest), `npm run test:db`, `npm run build`.
CI (`.github/workflows/quality.yml`) runs all of these plus the
concurrent-booking race test, `npm audit`, SEO checks and a gitleaks
secret scan on push/PR and weekly.

## Known limits (honest list)

- Live Supabase migration state cannot be verified from the repo.
- Edge Functions are not typechecked in CI (Deno); deploy and smoke-test
  `hospital-account`/`auth-bridge` after changes.
- No reproducible super-admin bootstrap in versioned migrations yet.
- Legacy browser-bcrypt password paths are being removed slice by slice;
  invite provisioning above is the replacement for staff accounts.
