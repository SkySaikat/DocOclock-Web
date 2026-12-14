# DocOclock security and release runbook

Updated 14 December 2026 (Asia/Dhaka).

## Authentication and data boundaries

The frontend uses Supabase Auth sessions. Local storage is a display cache, never authorization. Existing accounts migrate on a successful server-side password check through `auth-bridge`; passwords and password hashes are not readable with browser keys. Google access tokens are checked server-side for audience, expiry and verified email. Administrative accounts using the old published seed passwords are blocked and require owner-assisted recovery. Do not restore those passwords.

`profiles.auth_user_id` connects verified Auth identities to application profiles. Roles and assistant permissions are checked by database policies; patients cannot promote themselves. Doctor registration requires a verified email and stays pending until approval. The `public_doctors` view exposes only public professional fields. Clinical records, notifications, private identity photos and patient reports are restricted. Doctor ID previews use five-minute signed links for administrators.

Booking RPCs allocate serials and enforce duplicate/capacity limits in one transaction. Request IDs make booking retries idempotent. Completed/cancelled records cannot be reopened. Rescheduling either creates the replacement and cancels the original together, or changes neither. Prescriptions and medicine rows save together. Payment starts unpaid and requires a clinic action to be recorded as paid. A completed visit alone is not a payment.

## Deployment

1. Run `npm ci` and `npm run check`. Run `npm audit --audit-level=moderate`. These checks also run on pushes/PRs; the dependency audit runs weekly through GitHub Actions.
2. Review new files in `supabase/migrations` and apply only migrations not already applied. Never rerun migration 001 by itself: it replaces the legacy policy set. The root SQL files are historical references and deliberately refuse execution because they contain unsafe open policies/default seeds.
3. Deploy `supabase/functions/auth-bridge/index.ts`. Keep database/service keys server-side. `GOOGLE_CLIENT_ID` is the same public OAuth client ID used by the frontend. `ALLOWED_ORIGINS` defaults to the production Netlify origin and localhost:3000. Do not use wildcard origins. The Supabase dashboard retains its JWT gateway check; authentication and rate limits also run inside the endpoint.
4. Supabase Auth must use the production site URL and exact recovery/login redirects. Configure a production SMTP sender. Magic-link/registration email templates must include `{{ .Token }}` for the OTP form. Google login and password migration do not require sending OTP emails.
5. Deploy the frontend only with matching database RPCs. Netlify runs `npm run check` before publishing, and `SEO_FETCH_DOCTORS=1` creates static HTML and sitemap entries for approved public doctors. If fetching the directory fails, the build fails instead of publishing an incomplete sitemap.
6. Verify public listings, blocked anonymous clinical APIs, wrong-role routing, two-account booking/cancellation, prescription download, email OTP/recovery and private document access after every authentication/database release. Do not use real patient records for tests.

## Recovery and monitoring

Migration 001 preserves pre-release appointments, policies and bucket visibility in restricted `private.*_backup_20261214` tables. These are point-in-time migration backups, not a substitute for managed database backups or point-in-time recovery. Never expose them through the API. Avoid rolling the frontend back to the old browser-password implementation: it is incompatible with secure RLS. Repair forward or place the application in maintenance mode.

Review Supabase Auth failures/rate limits, failed database functions, Netlify build failures and dependency alerts. Investigate suspicious historic access because the prior project allowed anonymous access to sensitive tables; this repair cannot establish whether earlier data was copied. Only the owner should rotate existing credentials or restore administrative access after identity verification. Legacy accounts without a working verified email need owner assistance.

The old `send-otp` and `generate-prescription` functions are retired. The optional local admin email server requires a verified admin session, valid SMTP TLS and `VITE_ADMIN_EMAIL_API`; it is not deployed by this frontend release. The `update-location` function is not deployed and should not be enabled without a separate privacy review.

## Search and AI discovery

`/sitemap.xml`, `/robots.txt`, `/website.md` and `/llms.txt` describe public content only. Static public HTML includes titles, descriptions, canonical URLs and WebPage metadata. Private SPA pages start with noindex. Robots directives are not an access-control mechanism; Supabase RLS remains essential.

Submit the sitemap in Google Search Console using a verified property. Repeat generation when doctor listings change; Netlify builds refresh the public snapshot. Set `VITE_SITE_URL` to the verified production origin before moving domains. Markdown and llms.txt improve machine-readable access but do not guarantee inclusion, citations or ranking. Google and AI systems independently decide what to index or surface.

## Release limitations

A regression suite reduces repeat bugs; it cannot promise that all future issues or vulnerabilities are impossible. Full real-account acceptance testing, production email delivery, broad accessibility testing, backup restoration drills and historic-access investigation remain separate operational checks. Roadmap suggestions in the source report (Bangla localization, SMS/WhatsApp, mobile applications and payment gateways) are not implemented by this repair.
