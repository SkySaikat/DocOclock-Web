# Updated model — local implementation and acceptance record

Source: `dococlock-updated-model-draft-2026-12-24.pdf`, all nine pages. Work performed locally on 25 December 2026. This is an implementation record, not a production launch certificate.

**Nothing was committed, pushed, deployed, or applied to a remote database.** All database writes in this work used fictional data in disposable local PostgreSQL/PGlite databases. Normal builds remain separate from the explicitly marked mock preview.

> Update: [December 27 changes](HOSPITAL-ONBOARDING-2026-12-27.md) replace patient time-slot selection with automatic serial/time assignment and add hospital account management. The original slot-selection acceptance notes below describe the earlier version.

## Implemented behavior

- Stable public serials and independent queue positions. Walk-ins join behind waiting bookings. Explicit priority requires a reason and notifies displaced account holders. A cancelled capacity place can be reused without reusing its historical serial.
- ETA uses waiting patients ahead × consultation duration + remaining break/delay. The consulting patient does not count as a waiting patient ahead. Session expiry remains persisted, and closed sessions reject new bookings. Expired checkout holds free capacity during the booking transaction.
- An empty prescription is rejected. A doctor can explicitly complete without a prescription, which is recorded in history. Saving a prescription completes the consultation atomically. Saved patient demographics, including family patients and age zero, are retained in the prescription; clinical findings, tests and medicine instructions are included in PDF output. Automatic pharmacy order creation was removed from this pilot flow.
- Separate consultation collections, uncollected booked fees, serial receipts/credits, and assistant earnings. Mixed paid/unpaid cards do not subtract payments twice. Expired checkout holds have no Pay action and never inflate visit or revenue counts. Actual completion timestamps drive peak-hour counts and consultation duration. Public rating counts come from actual reviews.
- Assistant queue, arrival and walk-in screens use the linked doctor’s context. Doctor-only navigation and prescription controls are hidden; database permissions enforce the separation independently.
- Privacy, terms, pricing and cancellation/credit pages; support/feedback links; clean public Markdown; generated sitemap, robots and llms files. The policy text remains an operator-review draft.
- A verified-mobile account allowance, free-five expiry, credit wallet, pending payment holds, SSLCommerz server-validation handlers, report/follow-up exemption, assistant earning/payout ledgers, weekly payout summaries, and a basic weekly pilot report.

## Pricing defaults and launch protection

The PDF labels several business choices as proposals. The implementation uses the proposed defaults: five free online bookings, six-month free allowance, ৳20 afterwards, non-expiring credits, ৳10 assistant share only on eligible completed online visits, and 200 promo-funded completed visits per chamber per Dhaka calendar month. A no-show/late cancellation consumes the fee or free booking and earns no assistant share. Family bookings share the verified account owner’s allowance; family patients get a separate allowance only through their own verified account.

`private.serial_pricing_settings.enabled` defaults to **false**. With it disabled, bookings keep the existing no-online-charge behavior and do not consume the new free allowance. The SQL activation constraint requires merchant readiness, policy approval, business identity and a support phone. These defaults still need the operator’s decision before activation.

Payments are separate from consultation fees. A free serial with an ৳800 consultation totals **৳800**, correcting the contradictory free-booking example in the PDF. Paid/credit-funded serials total ৳820. The gateway charges only the ৳20 serial fee. No online consultation-fee payment is implemented.

The gateway handlers validate the provider’s server response, transaction ID, amount, BDT currency, validation reference and low-risk status before settlement. Duplicate callbacks are idempotent. A late verified payment credits the account and does not revive an expired slot. A paid/free/credit reschedule transfers the original entitlement without a second charge; failure rolls the entire change back. Pending checkout must be completed or cancelled first.

## Files and migration order

Apply **only after staging review**, in timestamp order:

1. `202612240001_queue_and_clinical_integrity.sql`
2. `202612240002_patient_serial_pricing.sql`
3. `202612240003_verification_and_family.sql`
4. `202612240004_session_and_billing_controls.sql`
5. `202612240005_pilot_reporting.sql`
6. `202612240006_availability_expiry.sql`

The verification migration deliberately hides doctors without a matching `doctor_verifications` record. **Do not apply it to production without reviewing existing doctors and preparing their genuine evidence references.** No proof was invented or copied from demo accounts. Admin approval now records BMDC evidence and an agreement reference; already-approved doctors without evidence also appear for review.

Historical root SQL files contain legacy bootstrap policies and credentials. Do not reapply them to a live project. `CLAUDE.md` was corrected so future work does not restore the old open-RLS/custom-browser-auth architecture.

Server-only Edge Function environment:

- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
- `SITE_URL` (the approved HTTPS site)
- `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`
- `SSLCOMMERZ_MODE=sandbox` until merchant sandbox acceptance; `live` only when ready
- `SERIAL_PAYMENTS_ENABLED=true` only after the separate database gate and launch checks

Never put gateway or service-role secrets in a `VITE_*` variable. Public operator configuration is documented in `.env.example`. Configure Supabase SMS for phone verification and SMTP for email/recovery. Real delivery was not exercised.

Official payment validation references: [SSLCommerz documentation](https://developer.sslcommerz.com/docs.html), [order validation](https://sandbox.sslcommerz.com/doc/v4/order-validation.html). Written merchant fees, taxes, refunds and settlement terms remain unverified; the PDF’s unit economics are assumptions, not measured results.

## Verification performed locally

- `SEO_FETCH_DOCTORS=0 npm run check`: passed TypeScript, **43 tests across 11 files**, the migrated database regression suite, production build and generated SEO checks. The offline build generated 11 public pages; the existing hosted build configuration fetches the verified directory separately. Build warnings remain for large JavaScript chunks; this is not a performance score.
- `npm run test:race`: two independent **real PostgreSQL 18** sessions compete for the last place. Exactly one commits, the other gets a clear capacity error. This script creates a fresh private Unix-socket cluster, never reads `.env`/`DATABASE_URL`, stops it, then removes its temporary files.
- Isolated backup/restore: a populated PGlite database was exported and restored into a new instance. Appointment and fee-ledger counts matched and anonymous clinical access stayed denied. This is **not** evidence that production Supabase backups can be restored.
- Fictional assistant credential through the real login UI: `01000000904` / `Demo@1234`, **local mock only**. Registered a walk-in, saw it at serial 15 behind existing waiting patients, marked another patient arrived, and confirmed a doctor prescription route redirected to the assistant dashboard.
- Fictional patient booking: unselected slot disabled Continue; review showed separate fees and policy links; confirmation and its primary action fit at **390×844, 956×900 and 1920×1080**. Back after logout returned to sign-in with the protected return path.
- These browser checks use mocked backend responses. They verify UI behavior; SQL regression tests independently verify authorization and money/queue rules. They do not prove a real Supabase assistant shift, gateway delivery or production realtime synchronization.

## Local review materials

- [Pilot operations and acceptance runbook](pilot/OPERATIONS.md): draft chamber agreement, verification checklist, assistant training, support and backup procedures.
- [Draft chamber QR poster](pilot/DRAFT-CHAMBER-POSTER.pdf): visibly marked not live; chamber/support fields need completion before use.
- Run `npm run dev:mock` for the isolated fictional preview at `http://127.0.0.1:3100`. Mock login does not create or change a production account.

## PDF correction matrix

“Local” means implemented with local regression or browser evidence. It does not mean deployed.

| PDF item | Disposition / evidence |
|---|---|
| A1 Fair walk-in order | Local: independent queue order, explicit reasoned priority, displaced notification, assistant browser registration and DB assertions. |
| A2 Stable serial | Local: immutable serial; separate capacity slot; reschedule retains old record and creates a replacement. |
| A3 Cancel/rebook capacity | Local: transaction tests repeatedly reuse capacity without reusing a public serial. |
| A4 Expiry | Local: end + 30-minute grace preserved; waiting/late records expire, consulting care does not auto-complete; pending holds expire after 10 minutes. |
| A5 Hours guard | Local: RPC rejects out-of-hours walk-ins; no silent override. |
| A6 Ahead/ETA | Local: shared waiting-only calculation and regression expectations. |
| A7 Duplicate/family | Local: early duplicate check and server guard; distinct family name and required valid mobile; retry cannot overwrite identity. |
| A8 Race/double submit | Local: idempotent requests plus two actual PostgreSQL sessions. |
| A9 Empty/no prescription | Local: SQL and editor checks; explicit doctor confirmation; visible no-prescription history. |
| A10 Save and end | Local: single transaction completes; next patient cannot silently complete the current visit. |
| A11 Prescription correctness | Local: persisted demographic snapshots, no default advice, correct instruction field, all three PDF templates tested for clinical content. Large/real clinical documents still require operator review. |
| A12 Active medicines | Existing deduplication/day-based expiry retained and regression-tested. |
| A13 Fee semantics | Local: paid-only collections; unpaid completed visits remain uncollected; separate serial and assistant ledgers. |
| A14 Claims | Local: public verified doctor view and real review count. Mock preview is fictional; production counts not re-audited in this local-only task. |
| A15 website.md | Local: public help only; no doctor/admin routes, role descriptions or example registration identifiers; footer no longer links it. |
| A16 Policies | Local draft pages and footer/review links. **Operator identity, actual retention policy and legal review required before charging.** |
| A17 Assistant | Local login/queue/walk-in/arrival/route checks and database permission tests. **Real staging credential/shift acceptance remains required.** |
| A18 Role guards | Existing guards retained; assistant wrong-role and logout/back checked locally. |
| A19 Guest tracking | Sign-in return supported. Guest name/mobile lookup intentionally unavailable, stated in terms. |
| A20 BMDC verification | Local enforcement and admin evidence workflow. **Actual per-doctor verification remains an operational task.** |
| A21 Loading/error states | Fees, queue, ledger, analytics, notifications and booking use loading/error states. No exhaustive slow-network audit of every legacy screen is claimed. |
| A22 Analytics | Local completion-hour aggregation, real duration average and online/walk-in/phone/no-show/expired counts. |
| A23 Notifications | Exact unread count, mark-all and visible failure states. Event idempotency tested in SQL. |
| A24 Backup/errors | Local restore drill and actionable failures. **Production restore drill remains required.** |
| B25 Confirmation fit | Local browser pass at all three requested widths. |
| B26 Responsive layout | Booking receipt tested at 390/956/1920; assistant mobile gutters improved; appointment tables retain mobile cards. Full-site/device coverage remains a pilot check. |
| B27 Contrast | Readable semantic labels retained. **No fresh PageSpeed contrast audit result claimed.** |
| B28 Modal/toasts | Booking header/actions stay fixed while the body scrolls; toast placement is below headers. |
| B29 Dates/times | Shared short date display and DD/MM/YYYY controls retained; booking receipt and queue clock normalized. Legacy secondary surfaces should be checked in the final full-site pass. |
| B30 Copy | Singular doctor count, optional-field cleanup, capacity-vs-serial wording, elapsed-session messaging. |
| B31 Confirmations | Patient cancellation identifies patient/doctor/date/serial; session end lists affected waiting patients and reason. |
| B32 Filters | Existing URL filters retained; search includes status/date forms. |
| B33 Filter/Rx row | Existing Reset and prescription detail interactions retained. |
| B34 Account/navigation | Existing account rows retained; doctor sections available to doctors, removed from assistant context. |
| B35 Required/review | Continue requires a slot; optional complaint labelled; walk-in review includes name/date/fee/source. |
| B36 Status labels | Waiting differs from Arrived; explicit arrival action; In consultation/Completed/Expired/No-show preserved. Pending payment is labelled and excluded from the live queue. |
| B37 Tap budget | Common self-booking path is six principal actions with existing date/chamber defaults; walk-in has three step actions. Text entry, alternative dates, family details and explicit no-prescription confirmation add interactions. |
| B38 Bangla | Fee/total/free-count/refund text and core live-queue labels toggle. **Full booking/banner localization remains incomplete: choose English-capable pilot chambers and disclose this limitation.** |
| B39 Performance | Existing compressed hero WebP files are about 16 KB each. **Mobile Performance ≥90, CLS <0.1 and contrast need a fresh production audit; not proven by a dev mock.** |
| B40 Support | Global support/feedback links, configurable phone/WhatsApp. **Actual contact numbers were not supplied; no fake numbers published.** |
| C41–45 Deferred | Rewards, advanced tracker/analytics, chains, online consultation fees, insurance/EMR, native apps, directory scale-up and waitlist automation remain deferred as requested. |

## Remaining model / pilot gates

1. Confirm the five proposed commercial defaults; supply the legal business identity, support channels, retention schedule, merchant agreement and named-assistant agreements.
2. Apply migrations to an isolated staging project, record genuine doctor verification, configure SMTP/SMS, and deploy the payment handlers there. Test payment success, failure, cancellation, delayed callback, duplicate callback, risk-review and reconciliation with merchant sandbox credentials.
3. Run the full PDF acceptance loop with separate real patient, doctor and assistant staging sessions, including realtime updates and production-style backup restoration. The in-memory preview is not a substitute.
4. Complete the performance/contrast and remaining responsive/localization audits before claiming a launch-quality pass.
5. The weekly pilot report shows overall online share, free/paid-credit counts, completions, no-shows, expiry, credits and assistant shares. **It does not yet measure fee-on cohort share, booking-6 conversion or week-12 retention.** Those need matched acquisition/cohort instrumentation and 8–12 weeks of pilot data. Record them in the pilot workbook/runbook; do not present overall share as paid conversion.
6. Same-name/age/doctor cross-profile patterns are flagged for admin review; staff-created walk-in/phone bookings never earn. **Trusted device/IP pattern capture is not implemented.** Do not treat absence of a flag as proof against account farming.
7. Payout records and weekly summaries do not transfer money. A human operator checks the ledger, transfers to the agreement’s bKash recipient, then records the verified reference through the server-only payout function.

No software change can guarantee that no future defect will occur. The repeatable local tests and existing scheduled CI checks provide regression protection; monitored pilot acceptance remains necessary. This release is **not a GO for paid launch** until the outstanding gates are satisfied.
