# Five-chamber pilot operations pack

Draft based on the 24 December model. Do not circulate the poster as a live offer until the feature, contact details and policies are active.

## Chamber agreement — one-page content for operator review

Operator legal name/address: **[complete]**. Doctor/chamber and verified BMDC reference: **[complete]**. Named assistant, verified payout recipient and bKash number: **[complete privately]**. Start date: **[complete]**.

The doctor pays no subscription. Patients receive the applicable five-free-serial allowance, then pay a separately itemised ৳20 online serial fee. The doctor’s consultation fee remains payable to the chamber. Payment never buys queue priority; walk-in/phone bookings stay free and share the fair queue.

The named assistant accrues ৳10 only for eligible completed patient-initiated online visits. No share accrues for staff-entered walk-in/phone visits, cancellation or no-show. Free-booking shares are operator-funded, subject to the agreed monthly promo cap (**draft: 200 completed free visits per chamber**). Payouts are weekly after reconciliation, with a per-booking ledger visible to the doctor and assistant. Record completed transfers, never promise an unmade transfer.

The doctor may exempt report/follow-up serials. Doctor absence or closure before a patient’s turn restores eligible free allowance or issues non-expiring serial credit. Early patient cancellation is eligible at least two hours before session start; late/no-show treatment follows the approved cancellation policy. Rescheduling transfers the entitlement and preserves both records.

Either side may end participation with seven days’ notice. Existing patient credits remain valid under the published policy. The parties approve the data-access/retention and patient-support arrangements separately. This is an unsigned operational draft requiring the operator’s review.

Doctor signature/date: __________ Assistant acknowledgement/date: __________ Operator signature/date: __________

## Verification checklist (one file per doctor)

Record actual BMDC number and check date; official registration evidence reference; identity match; current registration; confirmed chamber/address/schedule; signed agreement reference; reviewer identity; follow-up/expiry review date. Keep identity documents private. Admin approval stores references, not a fabricated verification claim. Existing doctors also need the checklist before the new public listing gate is enabled.

## Fifteen-minute assistant training

1. Minutes 0–3: sign in to the assistant portal; confirm linked doctor/chamber/date and permissions. Explain that prescriptions and doctor settings are unavailable to assistants.
2. Minutes 3–6: mark the doctor arrived, view waiting versus patient-arrived statuses, record arrival, call the next patient. Never finish the current visit silently. A doctor confirms no-prescription visits.
3. Minutes 6–9: add one walk-in/phone request with accurate name/mobile; verify its serial and queue position behind existing patients. Explain capacity reservations do not give queue priority.
4. Minutes 9–12: delay/break; explicit priority with reason; cancellation; ending a chamber session with affected-patient review. Check notifications and patient ahead count.
5. Minutes 12–15: distinguish consultation payment from online serial fee, open weekly assistant ledger, identify pending versus recorded paid amounts, practise contacting support and recording a pilot issue without medical details.

Patient script after activation: “Book from home, first five eligible serials free, and see your serial live. The consultation fee is separate. Online booking does not move you ahead of other patients.” Explain the six-month allowance and approved cancellation/credit rules when asked.

## Weekly review (8–12 weeks)

For each of five named chambers, record week/start/end, online/free/paid-credit/walk-in/phone/completed/no-show/expired counts, issued credits, assistant accruals and verified payouts. Use the admin weekly report and participant payout summaries. Investigate unmatched provider transactions before paying a share.

Maintain a separate consent-aware acquisition/cohort record to measure patients reaching bookings 3, 5 and 6; fee-on cohort online share; booking-6 conversion; free-to-paid completion/no-show changes; repeat use; and chamber retention at week 12. These cohort metrics are not implemented in the current basic report. Do not substitute total online share.

Draft targets from the source: fee-on online share at least 40%; completion-rate decline below 15%; credits below 10% of paid bookings; assistant earnings around ৳1,500/month at 50% adoption; five chambers retained at week 12. These are test hypotheses, not guarantees. Any fee experiment needs a separately approved price/policy change; this implementation fixes the serial price at ৳20.

## Acceptance and incident runbook

Run the full source-PDF loop in staging before launch. Record timestamps, appointment IDs, expected/actual serial, queue position, allowance/credit change and each role’s screen. Use fictional clinical content. Attach failed-action messages and gateway references privately; never post passwords, tokens or prescription screenshots to public issue trackers.

On a payment issue: stop new checkout via the server gate, preserve pending callbacks for reconciliation, compare the provider’s validated transaction with the database receipt, avoid repeat charges, and involve support. Do not delete ledgers to “fix” a balance. Actual cash refund handling follows the merchant agreement and approved policy.

On a queue issue: stop new intake if needed, preserve record identities, use explicit priority/closure operations, and communicate through the chamber’s approved support channel. Do not renumber historical serials or edit database rows ad hoc.

Production backup drill: restore a project backup into a separate restricted environment; compare counts and sample prescriptions/ledger relationships; verify RLS/auth/storage policies and pending transaction reconciliation. Record backup age, recovery time and operator. The local PGlite restore test only demonstrates the test harness/schema, not production recoverability.
