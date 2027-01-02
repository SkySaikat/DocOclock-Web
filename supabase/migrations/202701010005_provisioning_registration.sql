begin;
-- Slice D: invite-based staff provisioning, branch creation, registration
-- completeness (duplicate checks, rejection reason, chamber/schedule capture).
-- No password is ever typed by a doctor/hospital for another person: the
-- hospital-account Edge Function invites by email and the invitee sets their
-- own password on /reset-password. Profiles created here have password null.

alter table public.profiles add column if not exists registration_rejection_reason text;
alter table public.profiles add column if not exists registration_reviewed_at timestamptz;
alter table public.profiles add column if not exists registration_reviewed_by uuid references public.profiles(id);
-- Rejection reason is visible to the applicant themselves (and admins via RLS).
grant select(registration_rejection_reason,registration_reviewed_at) on public.profiles to authenticated;

-- Normalised lookup indexes (non-unique: legacy rows may still contain
-- case-variant duplicates; the RPCs below reject new duplicates with a clear
-- message under an advisory lock instead of failing this migration).
create index if not exists profiles_email_lower_idx on public.profiles(lower(trim(email))) where email is not null;
create index if not exists profiles_bmdc_norm_idx on public.profiles(upper(regexp_replace(bmdc_number,'[^A-Za-z0-9]','','g'))) where bmdc_number is not null;
create index if not exists profiles_phone_idx on public.profiles(phone) where phone is not null;
create index if not exists hospital_branches_name_idx on public.hospital_branches(hospital_id,lower(trim(name)));

-- ---------------------------------------------------------------------------
-- Doctor-created assistant invite (hospital-created assistants keep using
-- hospital_account_* and stay pending until the doctor approves).
-- ---------------------------------------------------------------------------
create or replace function public.doctor_assistant_check(p_actor uuid,p_email text,p_phone text) returns void
language plpgsql security definer set search_path='' as $$
declare actor public.profiles;
begin
 select * into actor from public.profiles where auth_user_id=p_actor and registration_status='approved';
 if actor.id is null or actor.role<>'DOCTOR' then raise exception 'Only an approved doctor can invite an assistant'; end if;
 if p_email is null or lower(trim(p_email)) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(trim(p_email))>254 then raise exception 'Enter a valid assistant email for the invitation'; end if;
 if coalesce(p_phone,'') !~ '^01[3-9][0-9]{8}$' then raise exception 'Assistant needs a valid Bangladesh mobile number (01XXXXXXXXX)'; end if;
 if exists(select 1 from public.profiles where lower(trim(email))=lower(trim(p_email))) then raise exception 'An account already uses this email. Existing accounts are never overwritten'; end if;
 if exists(select 1 from public.profiles where phone=p_phone) then raise exception 'An account already uses this mobile number'; end if;
end $$;

create or replace function public.doctor_assistant_finalize(p_actor uuid,p_auth uuid,p_email text,p_name text,p_phone text,p_permissions jsonb default '{}'::jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare member uuid; actor public.profiles; perms jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended(lower(trim(p_email)),41));
 perform pg_advisory_xact_lock(hashtextextended(coalesce(p_phone,''),42));
 perform public.doctor_assistant_check(p_actor,p_email,p_phone);
 if length(trim(coalesce(p_name,''))) not between 2 and 120 then raise exception 'Full name required (2–120 characters)'; end if;
 if not exists(select 1 from auth.users where id=p_auth and lower(email)=lower(trim(p_email))) then raise exception 'Authentication account mismatch'; end if;
 if exists(select 1 from public.profiles where auth_user_id=p_auth) then raise exception 'Authentication account already linked'; end if;
 select * into actor from public.profiles where auth_user_id=p_actor;
 perms=jsonb_build_object(
   'manage_queue',coalesce((p_permissions->>'manage_queue')::boolean,true),
   'manage_appointments',coalesce((p_permissions->>'manage_appointments')::boolean,true));
 insert into public.profiles(auth_user_id,email,full_name,role,registration_status,phone,parent_id,permissions,rating)
 values(p_auth,lower(trim(p_email)),trim(p_name),'ASSISTANT','approved',p_phone,actor.id,perms,0)
 returning id into member;
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data)
 values('profiles',member::text,'doctor_assistant_invited',actor.id::text,jsonb_build_object('doctor_id',actor.id));
 return member;
end $$;
revoke all on function public.doctor_assistant_check(uuid,text,text),public.doctor_assistant_finalize(uuid,uuid,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.doctor_assistant_check(uuid,text,text),public.doctor_assistant_finalize(uuid,uuid,text,text,text,jsonb) to service_role;

-- Hospital-created doctor: duplicate BMDC must fail clearly (verification is
-- still required before sign-in/listing, as before).
create or replace function public.hospital_account_check(p_actor uuid,p_hospital uuid,p_role text,p_email text,p_branch uuid default null,p_doctor uuid default null) returns void language plpgsql security definer set search_path='' as $$
declare actor public.profiles;
begin
 select * into actor from public.profiles where auth_user_id=p_actor and registration_status='approved';
 if actor.id is null or not (actor.role='SUPER_ADMIN' or (actor.role='HOSPITAL_ADMIN' and exists(select 1 from public.hospitals where id=p_hospital and owner_id=actor.id))) then raise exception 'Hospital account permission required'; end if;
 if not exists(select 1 from public.hospitals where id=p_hospital) then raise exception 'Hospital unavailable'; end if;
 if p_role not in ('HOSPITAL_ADMIN','DOCTOR','ASSISTANT','BRANCH_MANAGER') or p_role is null then raise exception 'Unsupported hospital role'; end if;
 if p_role='HOSPITAL_ADMIN' and actor.role<>'SUPER_ADMIN' then raise exception 'Only the platform administrator assigns hospital owners'; end if;
 if p_email is null or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(p_email)>254 then raise exception 'Valid email required'; end if;
 if exists(select 1 from public.profiles where lower(email)=lower(trim(p_email))) then raise exception 'An account already uses this email. Existing accounts are never overwritten; link an existing doctor from the roster'; end if;
 if p_role='BRANCH_MANAGER' and (p_branch is null or not exists(select 1 from public.hospital_branches where id=p_branch and hospital_id=p_hospital)) then raise exception 'Choose a branch in this hospital'; end if;
 if p_role='ASSISTANT' and (p_doctor is null or not exists(select 1 from public.doctor_hospitals d join public.profiles p on p.id=d.doctor_id where d.hospital_id=p_hospital and d.doctor_id=p_doctor and d.is_active and p.role='DOCTOR')) then raise exception 'Choose a doctor on this hospital roster'; end if;
end $$;

-- Same finalize as 202612270001 plus normalised duplicate BMDC/phone checks.
create or replace function public.hospital_account_finalize(p_actor uuid,p_auth uuid,p_hospital uuid,p_role text,p_email text,p_name text,p_phone text default null,p_bmdc text default null,p_specialty text default null,p_branch uuid default null,p_doctor uuid default null) returns uuid language plpgsql security definer set search_path='' as $$
declare member uuid; actor uuid; norm_bmdc text;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_hospital::text,27));
 perform pg_advisory_xact_lock(hashtextextended(lower(trim(p_email)),41));
 perform public.hospital_account_check(p_actor,p_hospital,p_role,p_email,p_branch,p_doctor);
 if length(trim(coalesce(p_name,''))) not between 2 and 120 then raise exception 'Full name required (2–120 characters)'; end if;
 if not exists(select 1 from auth.users where id=p_auth and lower(email)=lower(trim(p_email))) then raise exception 'Authentication account mismatch'; end if;
 if exists(select 1 from public.profiles where auth_user_id=p_auth) then raise exception 'Authentication account already linked'; end if;
 if p_role='DOCTOR' then
  if nullif(trim(p_bmdc),'') is null then raise exception 'BMDC number required'; end if;
  norm_bmdc=upper(regexp_replace(p_bmdc,'[^A-Za-z0-9]','','g'));
  perform pg_advisory_xact_lock(hashtextextended(norm_bmdc,43));
  if exists(select 1 from public.profiles where bmdc_number is not null and upper(regexp_replace(bmdc_number,'[^A-Za-z0-9]','','g'))=norm_bmdc) then raise exception 'A doctor account already uses this BMDC number. Link the existing doctor from the roster instead'; end if;
  if nullif(trim(coalesce(p_specialty,'')),'') is null then raise exception 'Specialty required for a hospital-created doctor'; end if;
 end if;
 if p_role='ASSISTANT' and coalesce(p_phone,'') !~ '^01[3-9][0-9]{8}$' then raise exception 'Assistant needs a valid Bangladesh mobile number'; end if;
 if nullif(trim(coalesce(p_phone,'')),'') is not null and exists(select 1 from public.profiles where phone=trim(p_phone)) then raise exception 'An account already uses this mobile number'; end if;
 select id into actor from public.profiles where auth_user_id=p_actor;
 insert into public.profiles(auth_user_id,email,full_name,role,registration_status,phone,bmdc_number,specialty,branch_id,parent_id,permissions,managed_hospital_id,rating)
 values(p_auth,lower(trim(p_email)),trim(p_name),p_role,case when p_role in ('DOCTOR','ASSISTANT') then 'pending' else 'approved' end,nullif(trim(p_phone),''),case when p_role='DOCTOR' then trim(p_bmdc) end,p_specialty,case when p_role='BRANCH_MANAGER' then p_branch end,case when p_role='ASSISTANT' then p_doctor end,'{}',p_hospital,0) returning id into member;
 if p_role='DOCTOR' then insert into public.doctor_hospitals(doctor_id,hospital_id,is_active) values(member,p_hospital,true);
 elsif p_role='HOSPITAL_ADMIN' then
  -- Replaced hospital admin loses access immediately.
  update public.profiles set registration_status='suspended' where id=(select owner_id from public.hospitals where id=p_hospital) and role='HOSPITAL_ADMIN' and id<>member;
  update public.hospitals set owner_id=member where id=p_hospital;
 elsif p_role='BRANCH_MANAGER' then
  update public.profiles set registration_status='suspended' where id=(select manager_id from public.hospital_branches where id=p_branch) and role='BRANCH_MANAGER';
  update public.hospital_branches set manager_id=member where id=p_branch;
 end if;
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data) values('profiles',member::text,'hospital_account_created',actor::text,jsonb_build_object('hospital_id',p_hospital,'role',p_role,'provisioning','email_invite'));
 return member;
end $$;
revoke all on function public.hospital_account_check(uuid,uuid,text,text,uuid,uuid),public.hospital_account_finalize(uuid,uuid,uuid,text,text,text,text,text,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.hospital_account_check(uuid,uuid,text,text,uuid,uuid),public.hospital_account_finalize(uuid,uuid,uuid,text,text,text,text,text,text,uuid,uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Branch creation (hospital admin first creates the branch, then invites a
-- branch manager for it). Duplicate names in one hospital are rejected.
-- ---------------------------------------------------------------------------
create or replace function public.create_hospital_branch(p_hospital uuid,p_name text,p_address text,p_contact text default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare branch uuid;
begin
 if not private.owns_hospital(p_hospital) then raise exception 'Hospital account permission required'; end if;
 if length(trim(coalesce(p_name,''))) not between 2 and 120 then raise exception 'Enter the branch name (2–120 characters)'; end if;
 if length(trim(coalesce(p_address,''))) not between 5 and 300 then raise exception 'Enter the full branch address'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_hospital::text||lower(trim(p_name)),44));
 if exists(select 1 from public.hospital_branches where hospital_id=p_hospital and lower(trim(name))=lower(trim(p_name))) then raise exception 'A branch with this name already exists in this hospital'; end if;
 insert into public.hospital_branches(hospital_id,name,address,contact_info)
 values(p_hospital,trim(p_name),trim(p_address),nullif(trim(coalesce(p_contact,'')),''))
 returning id into branch;
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data)
 values('hospital_branches',branch::text,'hospital_branch_created',private.profile_id()::text,jsonb_build_object('hospital_id',p_hospital));
 return branch;
end $$;
revoke all on function public.create_hospital_branch(uuid,text,text,text) from public,anon;
grant execute on function public.create_hospital_branch(uuid,text,text,text) to authenticated;

-- Branch isolation: a branch manager may read only their own branch row.
-- (branch_owner from 202612140001 already scopes writes to the hospital owner;
-- hospital_workspace/manages_branch scope roster/requests to the branch.)
create or replace function private.my_managed_branch() returns uuid language sql stable security definer set search_path='' as $$
 select branch_id from public.profiles where id=private.profile_id() and role='BRANCH_MANAGER' and registration_status='approved'
$$;
revoke all on function private.my_managed_branch() from public;
grant execute on function private.my_managed_branch() to authenticated;
drop policy if exists branch_manager_own_branch on public.hospital_branches;
create policy branch_manager_own_branch on public.hospital_branches for select to authenticated
 using(id=private.my_managed_branch() and manager_id=private.profile_id());

-- ---------------------------------------------------------------------------
-- Registration completeness.
-- Doctor self-apply: BMDC + specialty + ID photo (existing) + first chamber,
-- schedule and fees (new, optional-but-validated when supplied; the chamber
-- stays 'pending' and unbookable until verify_doctor activates it).
-- Duplicate BMDC/email/phone rejected with clear messages.
-- Patient: duplicate phone/email rejected clearly.
-- ---------------------------------------------------------------------------
create or replace function public.complete_registration(p_data jsonb,p_role text) returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.profiles; norm_bmdc text; norm_phone text; chamber uuid; day text; fee numeric; report_fee numeric; max_patients int;
begin
 perform public.ensure_my_profile();
 select * into p from public.profiles where auth_user_id=auth.uid() for update;
 if p.role<>'PATIENT' or p_role not in ('PATIENT','DOCTOR') then raise exception 'Registration not available'; end if;
 if length(trim(coalesce(p_data->>'name',''))) not between 2 and 120 then raise exception 'Enter your full name'; end if;
 norm_phone=nullif(regexp_replace(coalesce(p_data->>'phone',''),'[^0-9]','','g'),'');
 if norm_phone like '880%' then norm_phone=substr(norm_phone,3); end if;
 if norm_phone is not null then
  if norm_phone !~ '^01[3-9][0-9]{8}$' then raise exception 'Enter a valid Bangladesh mobile number (01XXXXXXXXX)'; end if;
  perform pg_advisory_xact_lock(hashtextextended(norm_phone,42));
  if exists(select 1 from public.profiles where phone=norm_phone and id<>p.id) then raise exception 'An account already uses this mobile number. Sign in or use account recovery instead'; end if;
 end if;
 if p_role='DOCTOR' then
  if split_part(coalesce(p_data->>'idPhotoUrl',''),'/',1)<>p.id::text or not exists(select 1 from storage.objects where bucket_id='doctor-id-photos' and name=p_data->>'idPhotoUrl') then raise exception 'Upload your ID document after verifying your email'; end if;
  if nullif(trim(coalesce(p_data->>'bmdcNumber','')),'') is null then raise exception 'BMDC number required'; end if;
  norm_bmdc=upper(regexp_replace(p_data->>'bmdcNumber','[^A-Za-z0-9]','','g'));
  if length(norm_bmdc)<3 then raise exception 'Enter a valid BMDC registration number'; end if;
  perform pg_advisory_xact_lock(hashtextextended(norm_bmdc,43));
  if exists(select 1 from public.profiles where id<>p.id and bmdc_number is not null and upper(regexp_replace(bmdc_number,'[^A-Za-z0-9]','','g'))=norm_bmdc) then raise exception 'A doctor account already uses this BMDC number. Sign in or contact support if this is you'; end if;
  if nullif(trim(coalesce(p_data->>'specialty','')),'') is null then raise exception 'Choose your primary specialty'; end if;
  -- First chamber/schedule/fees: all-or-nothing so approval can publish a
  -- bookable chamber without a second data-collection round.
  if nullif(trim(coalesce(p_data->>'chamberName','')),'') is not null then
   if length(trim(p_data->>'chamberAddress'))<5 then raise exception 'Enter the chamber address'; end if;
   fee=nullif(p_data->>'consultationFee','')::numeric;
   report_fee=coalesce(nullif(p_data->>'reportFee','')::numeric,0);
   if fee is null or fee<0 or fee>100000 or report_fee<0 or report_fee>100000 then raise exception 'Enter a valid consultation fee (0–100000 BDT)'; end if;
   if coalesce(p_data->>'scheduleStart','') !~ '^[0-9]{2}:[0-9]{2}$' or coalesce(p_data->>'scheduleEnd','') !~ '^[0-9]{2}:[0-9]{2}$'
      or (p_data->>'scheduleEnd')<=(p_data->>'scheduleStart') then raise exception 'Enter a valid chamber schedule (start before end)'; end if;
   max_patients=coalesce(nullif(p_data->>'maxPatients','')::int,30);
   if max_patients not between 1 and 200 then raise exception 'Daily patient limit must be 1–200'; end if;
   if jsonb_typeof(p_data->'scheduleDays')<>'array' or jsonb_array_length(p_data->'scheduleDays')=0 then raise exception 'Choose at least one chamber day'; end if;
  end if;
 end if;
 update public.profiles set full_name=trim(p_data->>'name'), phone=norm_phone,
  age=nullif(p_data->>'age','')::int,
  gender=p_data->>'gender',role=p_role,
  registration_status=case when p_role='DOCTOR' then 'pending' else 'approved' end,
  registration_rejection_reason=null,registration_reviewed_at=null,registration_reviewed_by=null,
  bmdc_number=case when p_role='DOCTOR' then trim(p_data->>'bmdcNumber') else null end,
  id_photo_url=case when p_role='DOCTOR' then p_data->>'idPhotoUrl' else p.id_photo_url end,
  specialty=p_data->>'specialty',degrees=p_data->>'degrees',rating=0
  where id=p.id returning * into p;
 if p_role='DOCTOR' and nullif(trim(coalesce(p_data->>'chamberName','')),'') is not null
    and not exists(select 1 from public.chambers where doctor_id=p.id and status='pending') then
  insert into public.chambers(doctor_id,hospital_name,address,consultation_fee,fee_report,daily_booking_limit,status)
  values(p.id,trim(p_data->>'chamberName'),trim(p_data->>'chamberAddress'),fee,report_fee,max_patients,'pending')
  returning id into chamber;
  for day in select distinct value from jsonb_array_elements_text(p_data->'scheduleDays') loop
   if day !~ '^[0-6]$' then raise exception 'Choose valid chamber days'; end if;
   insert into public.schedules(chamber_id,day_of_week,start_time,end_time,max_patients)
   values(chamber,day,p_data->>'scheduleStart',p_data->>'scheduleEnd',max_patients);
  end loop;
 end if;
 return to_jsonb(p)-'password'-'id_photo_url';
end $$;
revoke all on function public.complete_registration(jsonb,text) from public,anon;
grant execute on function public.complete_registration(jsonb,text) to authenticated;

-- Approve = verify (existing evidence gate) + activate the pending chamber.
create or replace function public.verify_doctor(p_doctor uuid,p_bmdc text,p_evidence text,p_agreement text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.is_admin() then raise exception 'Administrator verification required'; end if;
 if not exists(select 1 from public.profiles where id=p_doctor and role='DOCTOR' and bmdc_number=p_bmdc) then raise exception 'Doctor registration does not match'; end if;
 insert into public.doctor_verifications(doctor_id,bmdc_number,reviewed_by,evidence_reference,identity_matches,registration_current,chamber_confirmed,agreement_reference)
 values(p_doctor,p_bmdc,private.profile_id(),p_evidence,true,true,true,p_agreement)
 on conflict(doctor_id) do update set bmdc_number=excluded.bmdc_number,reviewed_by=excluded.reviewed_by,reviewed_at=now(),evidence_reference=excluded.evidence_reference,identity_matches=true,registration_current=true,chamber_confirmed=true,agreement_reference=excluded.agreement_reference;
 update public.profiles set registration_status='approved',registration_rejection_reason=null,
  registration_reviewed_at=now(),registration_reviewed_by=private.profile_id() where id=p_doctor;
 update public.chambers set status='active' where doctor_id=p_doctor and status='pending' and linked_hospital_id is null;
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data) values('profiles',p_doctor::text,'doctor_verification_recorded',private.profile_id()::text,jsonb_build_object('bmdc',p_bmdc));
end $$;
revoke all on function public.verify_doctor(uuid,text,text,text) from public,anon;
grant execute on function public.verify_doctor(uuid,text,text,text) to authenticated;

-- Reject with a reason the applicant sees at sign-in. Pending doctors only;
-- suspending an approved account stays on the existing admin path.
create or replace function public.reject_doctor_application(p_doctor uuid,p_reason text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.is_admin() then raise exception 'Administrator verification required'; end if;
 if length(trim(coalesce(p_reason,''))) not between 3 and 500 then raise exception 'Enter a rejection reason (3–500 characters) so the doctor can correct it'; end if;
 update public.profiles set registration_status='rejected',registration_rejection_reason=trim(p_reason),
  registration_reviewed_at=now(),registration_reviewed_by=private.profile_id()
 where id=p_doctor and role='DOCTOR' and registration_status='pending';
 if not found then raise exception 'Pending doctor application unavailable'; end if;
 update public.chambers set status='inactive' where doctor_id=p_doctor and status='pending';
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data)
 values('profiles',p_doctor::text,'doctor_application_rejected',private.profile_id()::text,jsonb_build_object('reason',trim(p_reason)));
end $$;
revoke all on function public.reject_doctor_application(uuid,text) from public,anon;
grant execute on function public.reject_doctor_application(uuid,text) to authenticated;

notify pgrst,'reload schema';
commit;
