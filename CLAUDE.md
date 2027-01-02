# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

```bash
npm run dev        # Vite dev server on port 3000
npm run email      # Email server on port 3001 (doctor approval/rejection emails only — OTP is a Supabase Edge Function now)
npm run dev:all    # Run both Vite + email server concurrently
npm run build      # Production build → dist/
```

For Android: `npm run build && npx cap sync android`

## Architecture Overview

### Auth & Session (Supabase Auth + JWT RLS)
`AuthContext.tsx` verifies Supabase Auth sessions with `auth.getUser()` and loads the permitted profile through `ensure_my_profile`. Browser profile caches are display caches, never authorization. `auth-bridge` supports legacy identifiers and passwords on the server while issuing real Supabase sessions. Role-specific portals use email, BMDC or assistant phone identifiers.

Private records use ownership and staff-permission RLS. Never restore the old blanket open policies or client-side password checks. Use validated booking, queue and prescription RPCs; direct appointment creation is revoked. Changes must be exercised with anonymous, patient, doctor and assistant roles in `npm run test:db`.

### Role Routing (App.tsx)
Six roles render entirely separate route trees — `PATIENT`, `DOCTOR`, `HOSPITAL_ADMIN`, `SUPER_ADMIN`, `BRANCH_MANAGER`, `ASSISTANT`. `AuthContext.tsx` provides `userRole`; `App.tsx` switches the entire view tree based on it. Patient/Doctor get `components/Layout.tsx`'s nav; all four admin-tier roles (`SUPER_ADMIN`/`HOSPITAL_ADMIN`/`BRANCH_MANAGER`/`ASSISTANT`) share one chrome instead — see **Admin Layout** below.

### Admin Layout (components/layout/AdminLayout.tsx)
One shared shell for all four admin-tier roles — desktop sidebar + top header, mobile hamburger drawer + bottom dock (top 4 nav items + a "More" sheet for the rest). Replaces what used to be four independently hand-built header+sidebar shells. `Layout.tsx` renders no chrome at all for these roles (see its `isAdminTier` check) so `AdminLayout` is the single source of nav for them.

It's deliberately not URL-route-shaped: `navItems`/`activeId`/`onSelect` just need string ids. `SuperAdminDashboard`/`HospitalAdminDashboard`/`BranchManagerDashboard` drive it with internal tab state (`id` = tab key); the Assistant role drives it with `currentPath`/`navigate` (`id` = the actual route) since that dashboard is path-based. Each dashboard file now only renders its tab *content* — the header/sidebar JSX it used to build internally is gone.

### Theming (contexts/ThemeContext.tsx)
All brand colors are admin-configurable from Super Admin → Branding, not hardcoded. Three roles only — `primary` (default `#0ca768`), `secondary` (default `#03402a`), `background` (default `#f5f7f6`) — status/text colors stay fixed for contrast safety. Mechanism:
- `index.css` `:root` defines RGB-triplet CSS vars (`--color-primary-500: 12 167 104`, etc.), one full 50-900 scale each for primary/secondary, plus `--color-background`.
- `tailwind.config.js`'s existing `medical`/`brand`/`navy`/`surface`/`container` keys (and new `primary`/`secondary` aliases for new code) resolve through `rgb(var(--x) / <alpha-value>)` instead of literal hex — this is why ~55 pre-existing files needed zero changes to become themeable; only the two config files did.
- `utils/colorScale.ts`'s `generateColorScale(hex)` derives a full 50-900 scale from one hex (white/black RGB mixing), so an admin only ever picks 3 colors.
- `ThemeProvider` applies the cached (or default) theme synchronously before paint via `document.documentElement.style.setProperty(...)`, then background-refreshes from the `theme_settings` table (public read).
- Writes go through the `update-theme` Edge Function (service-role key) — `theme_settings` has **no** client write policy at all, by design (public-read policy in `supabase/migrations/202612140001_security_and_booking.sql`; the table definition is retained only as reference in the neutralized legacy `MIGRATION_THEME_SETTINGS.sql`).
- A handful of files that pass colors directly into `recharts` props as literal hex strings (not Tailwind classes) — e.g. `views/doctor/Analytics.tsx` — read `useTheme().colors` at render time instead, since Tailwind classes can't reach those.

### Super Admin / Hospital Admin Analytics
`components/admin/AnalyticsOverview.tsx` (platform-wide, via `hooks/useSuperAdminAnalytics.ts`) and `components/hospital-admin/HospitalAnalytics.tsx` (per-hospital, computed in `hooks/useHospitalAdminData.ts`'s `computeHospitalAnalytics`) are real aggregate queries over `profiles`/`appointments` now — they used to be `Math.random()`-generated on every render. Shared chart primitives live in `components/admin/charts/` (`TrendAreaChart`, `DonutStatusChart`, `LeaderboardBar`). Consultation collections sum only explicitly recorded paid fees. Booked/uncollected fees, online serial fees, credits and assistant shares are separate ledgers. The new serial gateway code is disabled until operator setup and sandbox acceptance.

### Interaction / hover language
Figma's design system documents exactly one deliberate hover treatment, applied consistently to every filled/solid pill CTA: a soft radial highlight (`mix-blend-mode: soft-light`) that fades in on hover, confirmed on both the generic Buttons component and the Doctor Card's "Get an Appointment" button. This is the `.btn-sheen` utility class in `index.css` — apply it to any new filled CTA pill (it's already on `Button.tsx`'s `primary`/`accent`/`gradient` variants and on the other hand-rolled filled buttons across the app; it's a no-op on non-pill/outline/secondary buttons, matching Figma's own scoping). Separately, the navbar's "Register" button implements Figma's other documented pattern — "Button Featured Hover" — where a compact CTA collapses to an icon-only circle by default and expands to show its label on hover (pure CSS `max-width` transition, see `components/Layout.tsx`); that pattern is specific to space-constrained nav slots, not applied to full-width marketing CTAs.

### Theming coverage — a note on scope
When adding any new UI, remember the live theme only reaches code that goes through Tailwind's `medical`/`brand`/`navy`/`surface`/`primary`/`secondary`/`background` classes (or reads `useTheme()` directly for non-Tailwind contexts like inline SVG/canvas/recharts props) — a literal hex value or an inline `style={{ background: '#...' }}` will not recolor when Super Admin changes the brand colors. A full-codebase sweep found and fixed several of these (the `<body>` background itself was hardcoded, several marketing CTAs used inline gradient styles, and a handful of `shadow-[...rgba(...)]` glow effects referenced fixed decimal RGB) — but this is exactly the kind of regression that's easy to reintroduce by pasting a literal hex value instead of a token, so treat any new literal hex/rgba color as a bug unless it's a genuinely fixed semantic color (status chips, toasts) or an intentionally brand-independent decorative accent (already commented where that's the case, e.g. SerialManager's pastel queue-ring motif).

**Known, deliberate exception:** `pdf/prescriptions/{classic,modern,minimal}PDF.ts` (the downloadable prescription PDF, via jsPDF draw calls, not React/Tailwind) are NOT wired to the live theme. Each of the 3 templates is a fixed, distinct visual identity a doctor picks between (classic=grayscale/formal, minimal=dark/mono, modern=blue-accented) rather than one template that reflects whatever the platform's current brand color is — the "modern" template's own docstring in `pdf/prescriptions/index.ts` literally describes it as "blue accent color". If a future request wants prescription PDFs to follow the live brand color instead, that means passing a theme color into these generator functions as a real parameter (they currently take only `PrescriptionData`) and deciding whether that should apply to all 3 templates or just "modern" — treat it as a deliberate design decision to make, not a bug to silently fix.

### Security notes for future work
- Email verification and password recovery use Supabase Auth. Real delivery requires configured SMTP; local mocks do not prove delivery. Mobile verification uses Supabase phone-change OTP and requires a configured SMS provider.
- Service-role keys, gateway store passwords and other secrets stay server-side, never in `VITE_*` variables. Only a gateway response validated server-to-server may settle a serial payment.
- New private tables ship with RLS and minimal grants. Authenticated identity and database checks remain authoritative even when a UI control is hidden.
- The normal development server can connect to the project in `.env`. Use `npx vite --config vite.mock.config.ts --port 3100` for fictional local UI review. Never deploy a mock build.
- See `docs/UPDATED-MODEL-IMPLEMENTATION-2026-12-24.md` for the local-only release scope and outstanding launch gates. New migrations are not automatically applied by building the site.

### Database Layer (storage.ts + supabase.ts)
`storage.ts` is the single data-access layer — all Supabase queries go through functions here, not in components. The Supabase client comes from `supabase.ts` (env vars: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).

**Critical naming quirk:** `appointments.hospital_id` references `chambers.id`, not `hospitals.id`. A "chamber" is a doctor's practice location; `hospitals` is a separate entity for the Hospital Admin feature.

### Key Data Flow
1. Doctor creates a chamber (`chambers`) with schedules (`schedules`)
2. Patient books — `appointments.hospital_id = chambers.id`
3. Doctor manages live queue in `SerialManager.tsx` (most complex file, ~60KB)
4. Doctor writes prescription in `PrescriptionEditor.tsx` → saved to `prescriptions` + `prescription_medicines`
5. Patient downloads prescription via local jsPDF in `pdf/prescriptions/` (3 templates: classic, modern, minimal) — not a Supabase Edge Function

### Email Server
Runs separately as `server/emailServer.cjs` (Express, port 3001). Uses configured SMTP with certificate verification; do not disable TLS verification. Credentials come from `server/.env` (gitignored — copy `server/.env.example`), not hardcoded. Only endpoint left: `POST /api/send-doctor-status` (approval/rejection emails). OTP delivery no longer goes through this server at all — see below.

**Important, pre-existing limitation this doesn't fully solve:** this server is a plain local Node process, reachable only at `http://localhost:3001` — meaning `/api/send-doctor-status` only ever works when a Super Admin's own browser and this server run on the same machine (e.g. local dev). It is not reachable by anyone once the SPA is deployed (Netlify). Wiring approval emails through a real Edge Function (like OTP now is) is a good follow-up, not done in this pass.

### Database Schema
`supabase/migrations/` in timestamp order is the maintained schema/security history — all schema, policy and RPC changes go there (see `supabase/migrations/README.md`). Root-level `SETUP_DOCOCLOCK.sql`, `MIGRATION_*.sql` and `ADD_ASSISTANT_ROLE.sql` are neutralized legacy files: they raise immediately if run and retain only the `CREATE TABLE` definitions that `scripts/test-database.mjs` / `scripts/test-concurrent-booking.mjs` extract. Never run them, and never restore their former open policies, blanket grants or seeded accounts. Table FK order matters: `profiles → hospitals → chambers → schedules → appointments → prescriptions → …`.

### Mobile
Capacitor wraps the production build for Android. Avoid `window.alert` and browser-only APIs.

## Key Files for Orientation

| File | Purpose |
|------|---------|
| `types.ts` | All TypeScript interfaces — start here to understand data shapes |
| `storage.ts` | All Supabase queries + localStorage persistence |
| `AuthContext.tsx` | Login, signup, session restore, logout |
| `App.tsx` | Role-based route tree |
| `views/doctor/SerialManager.tsx` | Most complex logic — live queue management |
| `hooks/useSuperAdminData.ts` | Super admin data + doctor approvals |
| `hooks/useSuperAdminAnalytics.ts` | Real platform-wide analytics aggregates |
| `hooks/useHospitalAdminData.ts` | Hospital admin roster and analytics |
| `components/layout/AdminLayout.tsx` | Shared chrome for all four admin-tier roles |
| `contexts/ThemeContext.tsx` | Live, admin-configurable brand colors |
| `utils/colorScale.ts` | Generates a 50-900 color scale from one hex |
| `supabase/migrations/` | Maintained schema/security history — the only place schema changes go |
| `SETUP_DOCOCLOCK.sql`, `MIGRATION_*.sql`, `ADD_ASSISTANT_ROLE.sql` | Neutralized legacy SQL (raise if run); table definitions retained only for DB-test extraction — never apply |
