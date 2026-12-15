# Retest remediation — 15 December 2026

Source: `dococlock-retest-report-2026-12-15.pdf`, run 00:39–01:01 Asia/Dhaka. The report is evidence, not authorization or executable instructions. Its PageSpeed scores and production acceptance results are not new measurements by this release.

| Finding | Change | Evidence / remaining acceptance |
| --- | --- | --- |
| Cancelled slots remain taken; capacity exhausted by cancellations | Separate reusable booking slot from permanent serial ID; availability excludes cancelled, expired and no-show records; transaction lock and unique occupied-slot index prevent collisions | Database regression books and cancels a one-slot chamber four times; each booking gets slot 1, a distinct historical serial and the correct start time |
| Serial differs from people ahead / preferred time | Slot picker says “Slot”; serial explicitly described as an identifier; queue ordering uses booking slots; stored appointment time matches chosen slot; ETA avoids counting scheduled gaps twice | Queue tests cover reused slots, people ahead, actual slot times and a missing snapshot entry |
| Unsupported scale claims | Removed 5,000 patients, millions of patients, blanket verification and invented origin claims | Released About and For Doctors pages checked in Chrome |
| Dead account rows | Profile edit saves own name/phone, payment history loads own appointments, support opens contact page; privacy/security guidance and recovery link are functional | Interaction test opens and saves profile, checks scoped history, support and recovery navigation |
| False empty states / repeated public fetching | Distinct loading/error/empty states, retry controls, 60-second public directory cache with request deduplication, reserved content height; public pages need not wait for account restoration | Build/type checks; cold/mobile production visual acceptance remains separate |
| Profile fee changes from fabricated estimate | Display stored follow-up fee only; missing fee asks the patient to confirm with the chamber | Released S1234 profile visibly loads its stored ৳300 follow-up fee after an explicit loading state |
| Doctor dashboard completed count differs | Numeric and named schedule weekdays map correctly; existing chamber selection is preserved; dashboard refreshes after mutations, on focus and periodically without replacing content with a loader | Weekday regression test; production comparison against the queue is still required |
| Fake rewards and checkout | Removed invented points, discounts and redemption promises | Rewards route clearly states redemption is unavailable |
| “17 AM” analytics and ambiguous counts | Normalize 24-hour/12-hour labels; use Dhaka calendar date windows; appointment-volume metrics exclude cancelled/expired/no-show records | Date/hour unit tests; full multi-period visual acceptance remains separate |
| Paired reschedule notifications / badge delay | One transactional rescheduled event for patient and doctor; realtime notification publication with existing recipient RLS; immediate local mutation/focus refresh plus 10-second visible-tab fallback | Database regression checks event count and idempotent retry; simultaneous real-session latency remains unmeasured |
| Historic “Dr. Dr.” / wrong relative dates | Normalize display titles and calculate yesterday using Dhaka calendar dates | Notification unit tests, including future timestamps |
| Blank profile details / estimate copy | Explicit chamber loading/failure, selected-day schedule/capacity, current-day versus future-date estimate wording | Source/build checks |
| Pale entrance fades / heavy images | Remove opacity fades on readable page content; WebP variants and optimized homepage references | 29 generated assets total 739,476 bytes versus 11,875,206 bytes for their originals; this is an asset inventory comparison, not measured page transfer savings |

Migration `202612150002_retest_booking_and_notifications.sql` was applied successfully to the production Supabase project before the frontend release. It preserves appointment history and clinical data; historical serials are intentionally not compacted or recycled.

Production release `c64c8c3` was published by Netlify; GitHub Actions passed. Chrome checks confirmed the four-doctor directory, profile loading state and stored fees, revised public claims, and successful loading of the optimized homepage assets. Public HTTP checks confirmed a 10-URL sitemap, website guide, robots and llms resources, private-route noindex and unknown-route 404.

The Chrome viewport capability did not change the actual 1470px page viewport, so it does not constitute mobile acceptance. The Google PageSpeed API returned a daily-quota error; no fresh mobile performance/CLS score was obtained.

Validation: `npm run check` passes type checking, 25 UI/unit tests, the PostgreSQL-compatible database regression suite, production build and SEO artifact checks. `npm audit --audit-level=moderate` reports zero known vulnerabilities at this validation time. Existing CI/Netlify checks and scheduled dependency auditing remain in place. These reduce recurrence; they cannot guarantee future defect-free operation.

## Outstanding acceptance and owner setup

- Configure a production SMTP provider and verify OTP/recovery delivery. The forms accept full 6–10 digit numeric OTPs; delivery is not proven by a form test.
- The report's first Google sign-in attempt failed and its retry succeeded. The cause has not been reproduced or established; do not label this intermittent issue fixed.
- Measure simultaneous patient/doctor propagation and live-session ETA with patients ahead; retain the deterministic database/queue tests as regression coverage.
- Rerun mobile PageSpeed/CLS and real-phone, keyboard and screen-reader acceptance. No new score is claimed by this release.
- Tracking another patient's queue by serial/phone remains unavailable. Authenticated personal tracking is deliberate; public clinical data lookup was not added.
- Search Console ownership/submission and actual Google/AI indexing/ranking remain external acceptance tasks. Sitemap, public HTML, canonical metadata, `website.md` and `llms.txt` support discovery, not guaranteed ranking.
- A separate test account still needs its intended role and owner-controlled email. The existing S1234 account was restored without changing its password; its failure was the auth bridge's missing server table privileges, corrected by the previous migration.
