# Hospital onboarding and December 27 local updates

All changes are local and uncommitted. No Supabase schema, account, deployment or remote repository was changed. The previous hospital/branch screens existed, but their browser-side profile/password writes were incompatible with current authentication and several unchecked writes could report false success.

## Hospital onboarding

1. A hospital requests onboarding through the public Hospitals page → Contact. This does not automatically grant privileged access.
2. The platform administrator signs in at `/admin-login`, selects Super Admin, opens Hospitals and creates the facility.
3. Assign Admin creates a **new Supabase Auth account** through the server-only `hospital-account` function, then links the hospital owner in a checked transaction. Use a new email; an existing account is never overwritten or promoted by matching its email. Confirm the intended recipient before provisioning and share the initial password privately. The minimum is 12 characters; no email is sent automatically.
4. The hospital administrator signs in at `/admin-login` with Hospital selected. Their dashboard has Accounts, Roster, Branches, Sectors and Requests.
5. Accounts creates doctors, doctor assistants and branch managers. New doctors remain pending until the platform administrator records genuine BMDC verification. A hospital cannot self-approve a doctor.
6. An existing verified doctor can be linked through Roster. Linking creates membership, not an invented fee or schedule. The doctor submits their hospital chamber request from Practice Settings; the hospital administrator (or assigned branch manager) approves it atomically. The doctor then configures the actual consultation schedule.
7. Hospital-created assistants stay pending, without clinical/queue access, until the linked doctor explicitly approves them in Settings → Assistants. Approval grants the existing doctor-wide queue/appointment permissions; this is disclosed to the doctor. Assistants still cannot prescribe or edit doctor-only practice settings.
8. A branch manager is assigned to one branch. Replacing or removing that manager immediately revokes their former access. Branch managers can review their branch requests and manage its sectors; they cannot provision hospital accounts or manage another branch.

Accounts → Remove access removes a doctor's **hospital membership** and closes that hospital's chambers to new bookings. Active hospital appointments must first be resolved. The doctor's other practices, personal account, historical appointments and prescriptions remain intact. Hospital-managed assistants/branch managers are suspended. Removal never hard-deletes clinical history. Existing doctors may be re-linked via Roster; their chamber schedule is reviewed by the doctor before reopening.

Account actions are authorized server-side, not by hidden buttons. Tests cover cross-hospital/cross-branch denial, no account takeover, pending approvals, immediate permission revocation, request review atomicity and history preservation. Hospital administrative activity contains no patient identities or prescription text.

## Local rollout files (not applied)

Apply after reviewing against staging:

- `supabase/migrations/202612270001_hospital_accounts.sql`
- `supabase/migrations/202612270002_automatic_serial_booking.sql`
- Deploy `supabase/functions/hospital-account/index.ts` when ready, with the standard server-only Supabase URL and service credential and approved `ALLOWED_ORIGINS`. Never expose the service key in a browser variable.

The function verifies the operator's session, limits provisioning attempts, validates hospital/branch/doctor scope, creates a new Auth identity, and finalizes profile/membership. If finalization fails, it removes only the newly created Auth identity; a failed cleanup is reported for operator reconciliation. Browser code no longer hashes passwords for hospital/branch provisioning. The older doctor-owned assistant creation path remains separate.

Real Supabase Auth account creation and recovery-email delivery still require staging validation after you deploy; local SQL tests and fictional UI preview do not establish live delivery.

## Patient-facing changes

- The hero sample cycles through confirmation, queue progress, next in line and your turn. It has pause/manual controls, respects reduced motion and is clearly labelled as an illustration.
- Only the specialty strip directly after the hero remains.
- Find a Doctor starts with results and a compact Departments & symptoms disclosure. Choosing a category filters the results and collapses the category grid; URL filters and reset remain supported. The mobile result count no longer gets squeezed alongside sorting.
- Patients choose chamber/date, then confirm. **There is no time-slot selector in booking or rescheduling.** The server assigns serials in booking order and an estimated time from the serial/consultation duration. A client-supplied preferred slot is ignored, including old clients. Reusing cancelled capacity does not reuse the historical serial or move the new booking ahead. Same-day rescheduling cannot be used to select an earlier slot.
- Paid holds remain unconfirmed until payment validates. Explicit staff priority remains a deliberate, reasoned exception with notification; it is not a patient-selected time or a paid queue-jump. Times are estimates; the live queue accounts for delays and completed consultations.

The earlier December 24 report's requirement to select a time is superseded by the user's December 27 instruction. Existing historical appointment times are not rewritten.

## Local verification

- `SEO_FETCH_DOCTORS=0 npm run check`: passed TypeScript, **47 unit/component tests across 12 files**, all migrations and database regressions, production build and SEO checks. The hospital Edge Function also passed a local TypeScript check against the installed Supabase SDK (not a deployed runtime test).
- Real independent PostgreSQL sessions: last-place booking race and hospital-removal-versus-booking race.
- Mock browser: hero and doctor results inspected; department selection filters/collapses; mobile layout reviewed at 390px; hospital role fields and linked-doctor/branch choices checked; patient completed booking without choosing a time and received a serial/receipt.
- Browser account provisioning was not submitted. Fictional SQL fixtures exercised account lifecycle and authorization locally. No real accounts or messages were created.
