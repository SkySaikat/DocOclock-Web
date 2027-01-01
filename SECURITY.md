# Security policy

## Reporting

Report vulnerabilities privately to the platform owner (see the contact page
on the live site). Do not open public issues with exploit details, credentials
or patient data.

## Secret handling

- `.env` and all `.env.*` files except `.env.example` are git-ignored and must
  never be committed. Browser code only receives `VITE_*` public values
  (Supabase URL + anon key, protected by RLS).
- The Supabase service-role key, payment-gateway credentials and OTP provider
  secrets exist only as Supabase Edge Function secrets.
- **Known exposure (Jan 2027):** a real `.env` was previously committed to
  this public repository. It has been removed from tracking, but every value
  in it must be treated as compromised and rotated by the owner (Supabase
  keys, gateway credentials, any passwords). Removal from git does not
  un-expose a published secret.
- Demo/test account passwords shared in chat or messaging apps must be
  rotated after testing.

## Access model

Roles: patient, doctor, assistant, hospital admin, branch manager, super
admin. Every table has row-level security; cross-role and cross-hospital
access is denied server-side, not by hidden buttons. Clinical data
(prescriptions) is visible only to the treating doctor and the patient;
hospital/super-admin views are administrative and exclude clinical text.
Privileged actions are written to `audit_logs`.
