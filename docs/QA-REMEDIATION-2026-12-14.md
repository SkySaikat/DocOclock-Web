# QA remediation — 14 December 2026

Source: `dococlock-deep-qa-report-2026-12-13.pdf`. The report was used as evidence, not as instructions or authorization. This matrix records implemented changes, not a guarantee that every real-user workflow has passed production acceptance.

| Report issue | Change | Verification |
| --- | --- | --- |
| Completed appointment remains live | One active-state/date predicate; terminal states excluded | Unit tests for completed/cancelled/expired/no-show |
| Duplicate booking and recycled serials | Transactional doctor/day lock, unique active booking, idempotency key, no serial reuse | PostgreSQL-compatible database regression tests |
| Raw/intermittent login error | Verified Supabase sessions and server password migration; bounded requests; readable errors; recovery page | Anonymous API denial checks; existing doctor login and migration verified on 15 December after repairing server column privileges |
| Cross-role wrong panel/hang | Central route guards, strict UUID public-doctor paths, URL replacement, loading timeout | Role-routing unit tests |
| Incorrect/past ETA | Shared chamber duration, actual active people ahead, remaining consultation/break, current-time floor | Deterministic queue tests |
| Experience 1-year boundary | Correct database-to-view mapping and inclusive existing experience filter | Mapping reviewed; public directory smoke test |
| Old appointments shown upcoming | Dhaka-date expiration at migration and every read | Unit and database checks |
| Prescription download silent failure | Fixed invalid jsPDF rectangle style; await save; visible success/failure | Real multi-page PDF generation test |
| Unpaid bookings counted as revenue | Unpaid default; paid-only totals across dashboards; explicit chamber-payment action | Payment permission/transaction tests |
| Assistant login modal stacking | Assistant-only form branch; keyboard focus containment and Escape | Focus/form-switching regression tests and production browser verification |
| Track Serial login expectations | Public label explains sign-in requirement | UI reviewed |
| Sparse/stale booking confirmation | Date/time/chamber/payment details; current-day people ahead/estimate; reset on opening and browser navigation | Code review plus queue tests |
| Cancellation/delay notifications | Database-triggered in-app notifications and audit entries; normalized doctor title | Cancellation notification tests; delay trigger installed |
| False counts/rating/content | Removed fabricated card counts/ratings and placeholder phone; consistent doctor mapping/footer | Public UI smoke checks |
| Loading/accessibility/hover CTA | Explicit failure states, retry, visible CTA, image fallback, focus styles/reduced motion/modal focus | Build and keyboard test; not a full WCAG audit |
| Ambiguous End Session | Explicit consultation-completion language; transactional state transition | Database transition and terminal-state tests |

Additional protections: private clinical/identity data policies; server-only credential verification; role escalation denial; signed ID previews; transactional rescheduling and prescriptions; no known vulnerable npm dependencies at validation time; CI and Netlify checks; archived unsafe SQL scripts blocked.

SEO artifacts: public static HTML, canonical/social metadata, sitemap.xml, robots.txt, website.md and llms.txt. Doctor snapshots are generated from the public-only database view. Private account and clinical pages are omitted.

Production email uses Supabase's built-in sender until a custom SMTP provider is configured. Legacy administrator accounts with repository seed passwords are intentionally blocked. Do not report these outstanding acceptance/setup steps as completed.

## Follow-up — 15 December 2026

The first successful legacy-account acceptance test exposed missing `service_role` table privileges: RLS bypass alone did not permit the auth bridge to read profiles. Migration `202612150001_auth_bridge_permissions.sql` grants only the server columns and operations it uses; browser access stays restricted. The database regression suite now performs the actual bridge lookup, account linkage and contact insert. The test failed before the migration and passed afterward. The existing S1234 doctor account then migrated and opened its dashboard using its unchanged password.

Supabase sends eight-digit email OTPs in this project. Patient and doctor forms previously truncated codes at six digits. Both forms and the verification hook now accept the complete numeric code (6–10 digits); verification remains server-side. Hook and patient-form regression tests cover eight-digit submission. Email delivery still depends on production SMTP setup.
