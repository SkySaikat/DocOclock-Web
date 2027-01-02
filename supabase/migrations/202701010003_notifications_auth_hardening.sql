begin;
-- Slice B: notification dedupe + server-side approval notices,
-- doctor-verification bypass removal, browser password-write removal.
-- Notifications are only ever inserted by server triggers/RPCs (RLS denies
-- client inserts); this migration makes every such insert dedupe-aware and
-- moves approval notices server-side so they cannot silently no-op.

-- ---------------------------------------------------------------------------
-- 1. Notification dedupe (recipient + type + entity, status-toggle proof)
-- ---------------------------------------------------------------------------
alter table public.notifications add column if not exists dedupe_key text;
create index if not exists notifications_dedupe_idx
  on public.notifications (recipient_id, dedupe_key, created_at desc)
  where dedupe_key is not null;

-- Derive a stable dedupe key and collapse repeats inside a window by
-- updating the existing row to the latest event instead of inserting spam.
-- Appointment status events share one key per appointment, so toggling
-- waiting/late/consulting/... refreshes a single notification.
create or replace function private.dedupe_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  entity text;
  window_seconds int;
  existing uuid;
begin
  if new.recipient_id is null then return null; end if;
  entity := coalesce(
    new.metadata->>'appointment_id',
    new.metadata->>'entity_id',
    new.metadata->>'request_id',
    new.metadata->>'profile_id',
    new.metadata->>'doctor_id',
    new.metadata->>'hospital_id');
  if new.dedupe_key is null then
    if entity is null then return new; end if;
    if new.type like 'appointment\_%' then
      new.dedupe_key := 'appointment:' || entity || ':status';
    else
      new.dedupe_key := new.type || ':' || entity;
    end if;
  end if;
  window_seconds := case
    when new.type in ('approval_status','account_status','chamber_request_status','hospital_registration_status')
      then 86400
    else 300
  end;
  -- Serialize concurrent inserts for the same recipient+key.
  perform pg_advisory_xact_lock(hashtextextended(new.recipient_id::text || ':' || new.dedupe_key, 0));
  select id into existing from public.notifications
   where recipient_id = new.recipient_id
     and dedupe_key = new.dedupe_key
     and created_at > now() - make_interval(secs => window_seconds)
   order by created_at desc limit 1;
  if existing is not null then
    update public.notifications
       set title = new.title, body = new.body, type = new.type,
           link = new.link, metadata = new.metadata,
           is_read = false, created_at = now()
     where id = existing;
    return null; -- suppress the duplicate insert
  end if;
  return new;
end $$;
revoke all on function private.dedupe_notification() from public, anon, authenticated;
drop trigger if exists dedupe_notification on public.notifications;
create trigger dedupe_notification before insert on public.notifications
  for each row execute function private.dedupe_notification();

-- Re-assert recipient-scoped RLS: a notification is visible/updatable only by
-- its recipient profile, whatever their role or organisation. No client
-- insert/delete path exists; only server triggers/RPCs create rows.
alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;
grant select on public.notifications to authenticated;
grant update(is_read) on public.notifications to authenticated;
drop policy if exists own_notifications on public.notifications;
create policy own_notifications on public.notifications
  for select to authenticated using (recipient_id = private.profile_id());
drop policy if exists read_notification on public.notifications;
create policy read_notification on public.notifications
  for update to authenticated
  using (recipient_id = private.profile_id())
  with check (recipient_id = private.profile_id());

-- Doctor is not notified of their own walk-in creation; assistant-created
-- walk-ins and all status changes still notify the doctor (dedupe above
-- collapses status toggling into one refreshed row).
create or replace function private.appointment_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare title_text text; event_type text; actor uuid;
begin
  if tg_op = 'INSERT' and new.serial_fee_status = 'pending' then return new; end if;
  if tg_op = 'INSERT' then title_text := 'Appointment confirmed'; event_type := 'appointment_booked';
  elsif new.status = old.status then return new;
  else title_text := 'Appointment ' || new.status; event_type := 'appointment_' || new.status; end if;
  actor := private.profile_id();
  if coalesce(current_setting('dococlock.rescheduling', true), '') <> 'on' then
    if new.booking_owner_id is not null then
      insert into public.notifications(recipient_id,title,body,type,link,metadata)
      values (new.booking_owner_id, title_text,
        'Queue number #' || new.serial_number || ' · ' || new.appointment_date || ' · ' || new.hospital_name,
        event_type, '/patient/appointments', jsonb_build_object('appointment_id', new.id));
    end if;
    if tg_op <> 'INSERT' or actor is distinct from new.doctor_id then
      insert into public.notifications(recipient_id,title,body,type,link,metadata)
      values (new.doctor_id, title_text,
        'Queue number #' || new.serial_number || ' · ' || new.appointment_date,
        event_type, '/doctor/appointments', jsonb_build_object('appointment_id', new.id));
    end if;
  end if;
  insert into public.audit_logs(table_name,record_id,action,changed_by,new_data)
  values ('appointments', new.id::text, event_type,
    coalesce(actor::text, 'system'),
    jsonb_build_object('status', new.status, 'serial', new.serial_number));
  return new;
end $$;
revoke all on function private.appointment_notification() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Server-side approval notices (no client createNotification inserts)
-- ---------------------------------------------------------------------------
-- Any registration_status transition notifies the account holder, covering
-- verify_doctor, reject, suspend/reactivate, hospital-assistant approval and
-- hospital removal uniformly, whoever performed it.
create or replace function private.notify_registration_status() returns trigger
language plpgsql security definer set search_path='' as $$
declare title_text text; body_text text; home text;
begin
  if new.registration_status is not distinct from old.registration_status then return new; end if;
  if new.registration_status not in ('approved','rejected','suspended') then return new; end if;
  if private.profile_id() is not distinct from new.id then return new; end if;
  home := case new.role
    when 'DOCTOR' then '/doctor/dashboard'
    when 'ASSISTANT' then '/assistant/dashboard'
    when 'HOSPITAL_ADMIN' then '/hospital-admin/dashboard'
    when 'BRANCH_MANAGER' then '/branch-manager/dashboard'
    when 'SUPER_ADMIN' then '/admin/dashboard'
    else '/patient/home' end;
  title_text := case new.registration_status
    when 'approved' then 'Account approved'
    when 'suspended' then 'Account suspended'
    else 'Account application update' end;
  body_text := case new.registration_status
    when 'approved' then 'Your DocOclock account has been approved. You can now sign in.'
    when 'suspended' then 'Your DocOclock account access has been suspended. Contact the clinic or administrator.'
    else 'Your DocOclock account application was not approved at this time. Please contact support for more information.' end;
  insert into public.notifications(recipient_id,title,body,type,link,metadata,dedupe_key)
  values (new.id, title_text, body_text, 'approval_status', home,
    jsonb_build_object('entity_id', new.id, 'profile_id', new.id,
      'status', new.registration_status, 'role', new.role,
      'hospital_id', new.managed_hospital_id),
    'account-status:' || new.id::text);
  return new;
end $$;
revoke all on function private.notify_registration_status() from public, anon, authenticated;
drop trigger if exists notify_registration_status on public.profiles;
create trigger notify_registration_status
  after update of registration_status on public.profiles
  for each row execute function private.notify_registration_status();

-- Hospital chamber-request approve/reject notifies the doctor applicant.
create or replace function private.notify_chamber_request_status() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status is not distinct from old.status then return new; end if;
  if new.status not in ('approved','rejected') then return new; end if;
  if private.profile_id() is not distinct from new.doctor_id then return new; end if;
  insert into public.notifications(recipient_id,title,body,type,link,metadata,dedupe_key)
  values (new.doctor_id,
    case when new.status = 'approved' then 'Chamber request approved' else 'Chamber request update' end,
    case when new.status = 'approved'
      then 'The hospital approved your chamber request. Your chamber is now active.'
      else 'The hospital did not approve your chamber request.' ||
           case when nullif(trim(coalesce(new.note,'')),'') is not null
                then ' Reason: ' || trim(new.note) else '' end
    end,
    'chamber_request_status', '/doctor/dashboard',
    jsonb_build_object('entity_id', new.id, 'request_id', new.id,
      'hospital_id', new.hospital_id, 'status', new.status),
    'chamber-request-status:' || new.id::text);
  return new;
end $$;
revoke all on function private.notify_chamber_request_status() from public, anon, authenticated;
drop trigger if exists notify_chamber_request_status on public.chamber_requests;
create trigger notify_chamber_request_status
  after update of status on public.chamber_requests
  for each row execute function private.notify_chamber_request_status();

-- Hospital self-registration review: notify the applicant if an account with
-- the contact email exists (submission normally blocks existing emails, so
-- the no-account applicant still needs email — recorded in the audit log).
create or replace function private.notify_hospital_registration_status() returns trigger
language plpgsql security definer set search_path='' as $$
declare applicant uuid;
begin
  if new.status is not distinct from old.status then return new; end if;
  if new.status not in ('approved','rejected') then return new; end if;
  select id into applicant from public.profiles
   where lower(email) = lower(new.contact_email) limit 1;
  if applicant is null then return new; end if;
  insert into public.notifications(recipient_id,title,body,type,link,metadata,dedupe_key)
  values (applicant,
    case when new.status = 'approved' then 'Hospital registration approved' else 'Hospital registration update' end,
    case when new.status = 'approved'
      then 'Your hospital registration was approved. The platform team will provision the hospital-admin account.'
      else 'Your hospital registration was not approved.' ||
           case when nullif(trim(coalesce(new.review_note,'')),'') is not null
                then ' Reason: ' || trim(new.review_note) else '' end
    end,
    'hospital_registration_status', '/hospitals',
    jsonb_build_object('entity_id', new.id, 'request_id', new.id,
      'hospital_id', new.hospital_id, 'status', new.status),
    'hospital-registration-status:' || new.id::text);
  return new;
end $$;
revoke all on function private.notify_hospital_registration_status() from public, anon, authenticated;
drop trigger if exists notify_hospital_registration_status on public.hospital_registration_requests;
create trigger notify_hospital_registration_status
  after update of status on public.hospital_registration_requests
  for each row execute function private.notify_hospital_registration_status();

-- ---------------------------------------------------------------------------
-- 4. Verification bypass: a doctor cannot become/remain approved without a
--    matching verification record, via any status flip (admin UI, direct
--    table update, or service role). verify_doctor records evidence first.
-- ---------------------------------------------------------------------------
create or replace function private.require_doctor_verification_record() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.role = 'DOCTOR' and new.registration_status = 'approved'
     and (old.registration_status is distinct from 'approved'
          or new.role is distinct from old.role)
     -- A BMDC-number edit on an already-approved doctor is not gated here:
     -- public_doctors already requires a verification matching the current
     -- number before the doctor is visible/bookable.
     and not exists (select 1 from public.doctor_verifications v
                      where v.doctor_id = new.id
                        and v.bmdc_number = new.bmdc_number) then
    raise exception 'Doctor approval requires a recorded BMDC verification. Use the verification queue instead of changing status directly.';
  end if;
  return new;
end $$;
revoke all on function private.require_doctor_verification_record() from public, anon, authenticated;
drop trigger if exists require_doctor_verification_record on public.profiles;
create trigger require_doctor_verification_record
  before update on public.profiles
  for each row execute function private.require_doctor_verification_record();

-- Audited super-admin status change; the trigger above and the notice
-- trigger above apply. Replaces direct client table updates.
create or replace function public.set_user_registration_status(p_user uuid, p_status text)
returns text language plpgsql security definer set search_path='' as $$
declare target public.profiles;
begin
  if not private.is_admin() then raise exception 'Super admin permission required'; end if;
  if p_status not in ('approved','rejected','pending','suspended') then
    raise exception 'Unsupported account status';
  end if;
  select * into target from public.profiles where id = p_user for update;
  if target.id is null then raise exception 'Account unavailable'; end if;
  if target.id = private.profile_id() then
    raise exception 'You cannot change your own account status';
  end if;
  if p_status = 'approved' and target.role = 'DOCTOR'
     and not exists (select 1 from public.doctor_verifications v
                      where v.doctor_id = target.id
                        and v.bmdc_number = target.bmdc_number) then
    raise exception 'Doctor approval requires a recorded BMDC verification. Use the verification queue instead of changing status directly.';
  end if;
  update public.profiles set registration_status = p_status where id = p_user;
  insert into public.audit_logs(table_name,record_id,action,changed_by,new_data)
  values ('profiles', p_user::text, 'registration_status_changed',
    private.profile_id()::text,
    jsonb_build_object('from', target.registration_status, 'to', p_status, 'role', target.role));
  return p_status;
end $$;
revoke all on function public.set_user_registration_status(uuid,text) from public, anon;
grant execute on function public.set_user_registration_status(uuid,text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Browser password writes removed: no client role may write password
--    hashes. Assistant creation and admin reset go through the staff-account
--    Edge Function (Supabase Auth), finalized by service-role-only RPCs.
-- ---------------------------------------------------------------------------
revoke insert(password), update(password) on public.profiles from authenticated;
-- Direct browser profile inserts can no longer create staff accounts at all;
-- provisioning is server-side (hospital-account / staff-account functions).
drop policy if exists staff_profile_insert on public.profiles;

create or replace function public.assistant_account_finalize(
  p_actor uuid, p_auth uuid, p_email text, p_name text, p_phone text,
  p_permissions jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor public.profiles; member uuid; perms jsonb;
begin
  select * into actor from public.profiles
   where auth_user_id = p_actor and role = 'DOCTOR' and registration_status = 'approved';
  if actor.id is null then raise exception 'Approved doctor sign-in required'; end if;
  if length(trim(coalesce(p_name,''))) not between 2 and 120 then
    raise exception 'Full name required (2–120 characters)';
  end if;
  if coalesce(p_phone,'') !~ '^01[3-9][0-9]{8}$' then
    raise exception 'Assistant needs a valid Bangladesh mobile number';
  end if;
  if p_email is null or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(p_email) > 254 then
    raise exception 'Valid account email required';
  end if;
  if exists (select 1 from public.profiles where phone = p_phone) then
    raise exception 'An account already uses this mobile number. Existing accounts are never overwritten.';
  end if;
  if exists (select 1 from public.profiles where lower(email) = lower(trim(p_email))) then
    raise exception 'An account already uses this email. Existing accounts are never overwritten.';
  end if;
  if not exists (select 1 from auth.users where id = p_auth and lower(email) = lower(trim(p_email))) then
    raise exception 'Authentication account mismatch';
  end if;
  if exists (select 1 from public.profiles where auth_user_id = p_auth) then
    raise exception 'Authentication account already linked';
  end if;
  perms := jsonb_build_object(
    'manage_queue', coalesce((p_permissions->>'manage_queue')::boolean, false),
    'manage_appointments', coalesce((p_permissions->>'manage_appointments')::boolean, false));
  insert into public.profiles(auth_user_id,email,full_name,role,registration_status,phone,parent_id,permissions,rating)
  values (p_auth, lower(trim(p_email)), trim(p_name), 'ASSISTANT', 'approved', p_phone, actor.id, perms, 0)
  returning id into member;
  insert into public.audit_logs(table_name,record_id,action,changed_by,new_data)
  values ('profiles', member::text, 'assistant_account_created', actor.id::text,
    jsonb_build_object('doctor_id', actor.id));
  return member;
end $$;
revoke all on function public.assistant_account_finalize(uuid,uuid,text,text,text,jsonb)
  from public, anon, authenticated;
grant execute on function public.assistant_account_finalize(uuid,uuid,text,text,text,jsonb)
  to service_role;

-- After the Edge Function sets the Supabase Auth password, clear any legacy
-- browser-era hash and audit. p_auth links a newly created Auth identity for
-- legacy accounts that never migrated; existing links are never reassigned.
create or replace function public.password_reset_finalize(
  p_actor uuid, p_target uuid, p_auth uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare actor public.profiles; target public.profiles;
begin
  select * into actor from public.profiles
   where auth_user_id = p_actor and role = 'SUPER_ADMIN' and registration_status = 'approved';
  if actor.id is null then raise exception 'Super admin permission required'; end if;
  select * into target from public.profiles where id = p_target for update;
  if target.id is null then raise exception 'Account unavailable'; end if;
  if target.id = actor.id then raise exception 'Use account recovery for your own password'; end if;
  if p_auth is not null then
    if target.auth_user_id is not null and target.auth_user_id <> p_auth then
      raise exception 'Authentication account already linked';
    end if;
    if not exists (select 1 from auth.users where id = p_auth) then
      raise exception 'Authentication account mismatch';
    end if;
  end if;
  update public.profiles
     set auth_user_id = coalesce(auth_user_id, p_auth), password = null
   where id = p_target;
  insert into public.audit_logs(table_name,record_id,action,changed_by,new_data)
  values ('profiles', p_target::text, 'password_reset_by_admin', actor.id::text,
    jsonb_build_object('role', target.role, 'linked_auth', p_auth is not null));
end $$;
revoke all on function public.password_reset_finalize(uuid,uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.password_reset_finalize(uuid,uuid,uuid) to service_role;

notify pgrst, 'reload schema';
commit;
