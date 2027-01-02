begin;
-- PR1 audit slice A (DB/RLS): findings 1, 2, 12, 13, 18 + overnight sessions.
-- Finding 19 (admin-ops wrong-user tests) is test-only; see
-- scripts/test-audit-slice-a.mjs.

-- ===========================================================================
-- 1. public_doctors (and every other public view) must not be writable.
-- Supabase default privileges can grant insert/update/delete on views to
-- anon/authenticated; a simple view over profiles is auto-updatable, so a
-- write grant would let clients rewrite doctor rows through the view.
-- security_invoker is deliberately NOT used: anon has no select on profiles /
-- doctor_verifications (by design), so an invoker view would return nothing
-- and granting base-table reads to fix that would leak private columns.
-- Owner-rights read + security_barrier + select-only grants is the safe shape.
-- ===========================================================================
do $$ declare r record; begin
 for r in select viewname from pg_views where schemaname='public' loop
  execute format('revoke insert,update,delete,truncate,references,trigger on public.%I from public,anon,authenticated',r.viewname);
 end loop;
 for r in select matviewname from pg_matviews where schemaname='public' loop
  execute format('revoke insert,update,delete,truncate,references,trigger on public.%I from public,anon,authenticated',r.matviewname);
 end loop;
end $$;
revoke all on public.public_doctors from public,anon,authenticated;
grant select on public.public_doctors to anon,authenticated;

-- ===========================================================================
-- 2. Hospitals: only the platform creates hospitals.
-- The old hospital_owner policy was FOR ALL with check(owner_id=me), so any
-- patient could insert a hospital they own, link a verified doctor with
-- hospital_link_doctor, and read that doctor's email/phone via hospital_team.
-- Creation now happens only via review_hospital_registration (security
-- definer, super-admin reviewed) or a super admin directly. Owners may
-- update their own hospital but cannot transfer ownership; only a super
-- admin deletes.
-- ===========================================================================
drop policy if exists hospital_owner on public.hospitals;
drop policy if exists hospital_insert_admin on public.hospitals;
create policy hospital_insert_admin on public.hospitals for insert to authenticated
 with check(private.is_admin());
drop policy if exists hospital_update_owner on public.hospitals;
create policy hospital_update_owner on public.hospitals for update to authenticated
 using(private.owns_hospital(id))
 with check(private.is_admin() or owner_id=private.profile_id());
drop policy if exists hospital_delete_admin on public.hospitals;
create policy hospital_delete_admin on public.hospitals for delete to authenticated
 using(private.is_admin());

create or replace function private.guard_hospital_owner() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.owner_id is distinct from old.owner_id
    and current_setting('role',true) not in ('none','service_role')
    and not private.is_admin() then
  raise exception 'Only the platform administrator can change hospital ownership';
 end if;
 return new;
end $$;
revoke all on function private.guard_hospital_owner() from public,anon,authenticated;
drop trigger if exists guard_hospital_owner on public.hospitals;
create trigger guard_hospital_owner before update on public.hospitals
 for each row execute function private.guard_hospital_owner();

-- Doctor private contacts are not exposed merely because a hospital linked
-- the doctor (linking needs no doctor consent). Email/phone are returned
-- only for accounts this hospital provisioned (managed_hospital_id) or to a
-- super admin; externally linked doctors show public roster fields only.
create or replace function public.hospital_team(p_hospital uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.owns_hospital(p_hospital) then raise exception 'Hospital account permission required'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'full_name',p.full_name,
   'email',case when p.managed_hospital_id=p_hospital or private.is_admin() then p.email end,
   'phone',case when p.managed_hospital_id=p_hospital or private.is_admin() then p.phone end,
   'role',p.role,'specialty',p.specialty,'bmdc_number',p.bmdc_number,'registration_status',p.registration_status,'parent_id',p.parent_id,'branch_id',p.branch_id,'is_active',case when p.role='DOCTOR' then coalesce(d.is_active,false) else p.registration_status<>'suspended' end) order by p.full_name)
 from public.profiles p left join public.doctor_hospitals d on d.doctor_id=p.id and d.hospital_id=p_hospital
 where (p.role='DOCTOR' and d.doctor_id is not null) or (p.managed_hospital_id=p_hospital and p.role in ('ASSISTANT','BRANCH_MANAGER'))),'[]'::jsonb);
end $$;
revoke all on function public.hospital_team(uuid) from public,anon;
grant execute on function public.hospital_team(uuid) to authenticated;

-- Neutralise links created through the old self-service hospital path: a
-- hospital whose owner is not a hospital/platform admin was never created
-- through registration review or provisioning. Deactivate (not delete) its
-- doctor links so history survives and a super admin can re-approve.
insert into public.audit_logs(table_name,record_id,action,changed_by,new_data)
select 'doctor_hospitals',d.doctor_id::text,'doctor_link_deactivated_unapproved_hospital','system',
       jsonb_build_object('hospital_id',d.hospital_id,'owner_id',h.owner_id)
from public.doctor_hospitals d
join public.hospitals h on h.id=d.hospital_id
join public.profiles o on o.id=h.owner_id
where d.is_active and o.role not in ('HOSPITAL_ADMIN','SUPER_ADMIN');
update public.doctor_hospitals d set is_active=false
from public.hospitals h join public.profiles o on o.id=h.owner_id
where d.hospital_id=h.id and d.is_active and o.role not in ('HOSPITAL_ADMIN','SUPER_ADMIN');

-- ===========================================================================
-- 12. Rejected doctors can re-apply.
-- complete_registration only accepted PATIENT profiles, so a rejected
-- DOCTOR profile could never resubmit, and its BMDC number stayed taken.
-- Now: rejection frees the BMDC number (kept in the audit log) and
-- deactivates hospital links; the same verified-email account resubmits
-- through complete_registration, which returns it to 'pending'. The email
-- stays on the profile because it is the auth identity used to prove the
-- resubmission is the same person and to show the rejection reason; it no
-- longer blocks re-application.
-- ===========================================================================
insert into public.audit_logs(table_name,record_id,action,changed_by,new_data)
select 'profiles',id::text,'doctor_bmdc_freed_on_rejection','system',
       jsonb_build_object('bmdc_number',bmdc_number)
from public.profiles
where role='DOCTOR' and registration_status='rejected' and bmdc_number is not null;
update public.profiles set bmdc_number=null
where role='DOCTOR' and registration_status='rejected' and bmdc_number is not null;

create or replace function public.reject_doctor_application(p_doctor uuid,p_reason text) returns void language plpgsql security definer set search_path='' as $$
declare old_bmdc text;
begin
 if not private.is_admin() then raise exception 'Administrator verification required'; end if;
 if length(trim(coalesce(p_reason,''))) not between 3 and 500 then raise exception 'Enter a rejection reason (3–500 characters) so the doctor can correct it'; end if;
 select bmdc_number into old_bmdc from public.profiles
  where id=p_doctor and role='DOCTOR' and registration_status='pending';
 update public.profiles set registration_status='rejected',registration_rejection_reason=trim(p_reason),
  registration_reviewed_at=now(),registration_reviewed_by=private.profile_id(),bmdc_number=null
 where id=p_doctor and role='DOCTOR' and registration_status='pending';
 if not found then raise exception 'Pending doctor application unavailable'; end if;
 update public.chambers set status='inactive' where doctor_id=p_doctor and status='pending';
 update public.doctor_hospitals set is_active=false where doctor_id=p_doctor and is_active;
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data)
 values('profiles',p_doctor::text,'doctor_application_rejected',private.profile_id()::text,
        jsonb_build_object('reason',trim(p_reason),'bmdc_number',old_bmdc));
end $$;
revoke all on function public.reject_doctor_application(uuid,text) from public,anon;
grant execute on function public.reject_doctor_application(uuid,text) to authenticated;

-- Profile-privilege guard: allow exactly the rejected -> pending resubmit
-- transition for the account holder, nothing else new.
create or replace function private.guard_profile_privileges() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if current_setting('role',true) in ('none','service_role') then return new; end if;
 if tg_op='UPDATE' then
  if new.role='ASSISTANT' and new.managed_hospital_id is not null and new.registration_status='approved' and not exists(select 1 from public.doctor_hospitals where hospital_id=new.managed_hospital_id and doctor_id=new.parent_id and is_active) then raise exception 'Doctor is no longer linked to this hospital'; end if;
  if new.password is distinct from old.password and old.auth_user_id is not null then raise exception 'Use secure account recovery to change this password'; end if;
  if (new.role,new.registration_status,new.parent_id,new.permissions,new.branch_id,new.password) is distinct from (old.role,old.registration_status,old.parent_id,old.permissions,old.branch_id,old.password) then
   if private.is_admin() then return new; end if;
   if old.managed_hospital_id is not null and private.owns_hospital(old.managed_hospital_id) and old.role in ('ASSISTANT','BRANCH_MANAGER') and new.role=old.role and new.parent_id is not distinct from old.parent_id and new.branch_id is not distinct from old.branch_id and new.password is not distinct from old.password and new.registration_status='suspended' and new.permissions='{}'::jsonb then return new; end if;
   if old.role='ASSISTANT' and old.parent_id=private.profile_id() and new.role=old.role and new.parent_id=old.parent_id and new.branch_id is not distinct from old.branch_id then return new; end if;
   if old.role='BRANCH_MANAGER' and new.role=old.role and new.branch_id is not distinct from old.branch_id and exists(select 1 from public.hospital_branches b where b.id=old.branch_id and private.owns_hospital(b.hospital_id)) then return new; end if;
   if old.role='PATIENT' and old.auth_user_id=auth.uid() and new.role='DOCTOR' and new.registration_status='pending' and new.parent_id is null and new.branch_id is null and new.password is not distinct from old.password and new.permissions is not distinct from old.permissions then return new; end if;
   if old.role='DOCTOR' and old.registration_status='rejected' and old.auth_user_id=auth.uid() and new.role='DOCTOR' and new.registration_status='pending' and new.parent_id is not distinct from old.parent_id and new.branch_id is not distinct from old.branch_id and new.password is not distinct from old.password and new.permissions is not distinct from old.permissions then return new; end if;
   raise exception 'Profile privilege change is not allowed';
  end if;
 end if;
 return new;
end $$;

-- ID-photo upload on re-application: private.profile_id() requires an
-- approved profile, so a rejected doctor could not upload a corrected ID.
-- Own-folder storage access now uses the auth-linked profile in any
-- non-suspended status; the folder must still be exactly their profile id.
create or replace function private.my_profile_id() returns uuid language sql stable security definer set search_path='' as $$
 select id from public.profiles where auth_user_id=auth.uid() and registration_status<>'suspended' limit 1
$$;
revoke all on function private.my_profile_id() from public,anon;
grant execute on function private.my_profile_id() to authenticated;
drop policy if exists own_assets on storage.objects;
create policy own_assets on storage.objects for all to authenticated
 using(bucket_id in ('avatars','doctor-id-photos','patient-reports') and (storage.foldername(name))[1]=private.my_profile_id()::text)
 with check(bucket_id in ('avatars','doctor-id-photos','patient-reports') and (storage.foldername(name))[1]=private.my_profile_id()::text);

create or replace function public.complete_registration(p_data jsonb,p_role text) returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.profiles; norm_bmdc text; norm_phone text; chamber uuid; day text; fee numeric; report_fee numeric; max_patients int; resubmit boolean;
begin
 perform public.ensure_my_profile();
 select * into p from public.profiles where auth_user_id=auth.uid() for update;
 resubmit := p.role='DOCTOR' and p.registration_status='rejected' and p_role='DOCTOR';
 if not ((p.role='PATIENT' or resubmit) and p_role in ('PATIENT','DOCTOR')) then raise exception 'Registration not available'; end if;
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
  if exists(select 1 from public.profiles where id<>p.id and registration_status<>'rejected' and bmdc_number is not null and upper(regexp_replace(bmdc_number,'[^A-Za-z0-9]','','g'))=norm_bmdc) then raise exception 'A doctor account already uses this BMDC number. Sign in or contact support if this is you'; end if;
  if nullif(trim(coalesce(p_data->>'specialty','')),'') is null then raise exception 'Choose your primary specialty'; end if;
  if nullif(trim(coalesce(p_data->>'chamberName','')),'') is not null then
   if length(trim(p_data->>'chamberAddress'))<5 then raise exception 'Enter the chamber address'; end if;
   fee=nullif(p_data->>'consultationFee','')::numeric;
   report_fee=coalesce(nullif(p_data->>'reportFee','')::numeric,0);
   if fee is null or fee<0 or fee>100000 or report_fee<0 or report_fee>100000 then raise exception 'Enter a valid consultation fee (0–100000 BDT)'; end if;
   -- Overnight chambers (end before start, e.g. 20:00-02:00) are valid;
   -- only a zero-length session is not.
   if coalesce(p_data->>'scheduleStart','') !~ '^[0-9]{2}:[0-9]{2}$' or coalesce(p_data->>'scheduleEnd','') !~ '^[0-9]{2}:[0-9]{2}$'
      or (p_data->>'scheduleEnd')=(p_data->>'scheduleStart') then raise exception 'Enter a valid chamber schedule (start and end must differ; overnight sessions may end after midnight)'; end if;
   max_patients=coalesce(nullif(p_data->>'maxPatients','')::int,30);
   if max_patients not between 1 and 200 then raise exception 'Daily patient limit must be 1–200'; end if;
   if jsonb_typeof(p_data->'scheduleDays')<>'array' or jsonb_array_length(p_data->'scheduleDays')=0 then raise exception 'Choose at least one chamber day'; end if;
  end if;
 end if;
 update public.profiles set full_name=trim(p_data->>'name'), phone=norm_phone,
  email=coalesce(email,(select u.email from auth.users u where u.id=auth.uid())),
  age=nullif(p_data->>'age','')::int,
  gender=p_data->>'gender',role=p_role,
  registration_status=case when p_role='DOCTOR' then 'pending' else 'approved' end,
  registration_rejection_reason=null,registration_reviewed_at=null,registration_reviewed_by=null,
  bmdc_number=case when p_role='DOCTOR' then trim(p_data->>'bmdcNumber') else null end,
  id_photo_url=case when p_role='DOCTOR' then p_data->>'idPhotoUrl' else p.id_photo_url end,
  specialty=p_data->>'specialty',degrees=p_data->>'degrees',rating=0
  where id=p.id returning * into p;
 if p_role='DOCTOR' and nullif(trim(coalesce(p_data->>'chamberName','')),'') is not null then
  -- Reuse the chamber deactivated by a rejection instead of piling up a new
  -- inactive chamber on every re-application cycle.
  select id into chamber from public.chambers
   where doctor_id=p.id and status='inactive' and linked_hospital_id is null
   order by created_at desc limit 1;
  if chamber is not null and not exists(select 1 from public.chambers where doctor_id=p.id and status='pending') then
   update public.chambers set hospital_name=trim(p_data->>'chamberName'),
    address=trim(p_data->>'chamberAddress'),consultation_fee=fee,fee_report=report_fee,
    daily_booking_limit=max_patients,status='pending' where id=chamber;
   delete from public.schedules where chamber_id=chamber;
  elsif not exists(select 1 from public.chambers where doctor_id=p.id and status='pending') then
   insert into public.chambers(doctor_id,hospital_name,address,consultation_fee,fee_report,daily_booking_limit,status)
   values(p.id,trim(p_data->>'chamberName'),trim(p_data->>'chamberAddress'),fee,report_fee,max_patients,'pending')
   returning id into chamber;
  else
   chamber=null;
  end if;
  if chamber is not null then
   for day in select distinct value from jsonb_array_elements_text(p_data->'scheduleDays') loop
    if day !~ '^[0-6]$' then raise exception 'Choose valid chamber days'; end if;
    insert into public.schedules(chamber_id,day_of_week,start_time,end_time,max_patients)
    values(chamber,day,p_data->>'scheduleStart',p_data->>'scheduleEnd',max_patients);
   end loop;
  end if;
 end if;
 return to_jsonb(p)-'password'-'id_photo_url';
end $$;
revoke all on function public.complete_registration(jsonb,text) from public,anon;
grant execute on function public.complete_registration(jsonb,text) to authenticated;

-- ===========================================================================
-- 13 + overnight. Online capacity counts online bookings only: walk-ins and
-- phone bookings join the same fair queue but must not consume (or be
-- double-counted against) online places, in either the capacity count or
-- slot occupancy. The displayed ETA is derived from active patients ahead
-- in service order (on-time waiting + consulting; late patients are served
-- after on-time arrivals, payment holds are not confirmed), never from the
-- never-reused serial number, so cancellations cannot push the ETA past
-- closing. Overnight sessions (end <= start) end the next day, including a
-- session that started yesterday and is still running after midnight.
-- ===========================================================================
-- The occupied-slot unique index also counted walk-ins against online
-- places. Slot uniqueness now applies within online bookings only; walk-in
-- registration still checks occupancy under the doctor/day lock.
drop index if exists public.appointments_occupied_booking_slot;
create unique index appointments_occupied_online_booking_slot
 on public.appointments(hospital_id,appointment_date,booking_slot_number)
 where booking_source='online' and booking_slot_number is not null
   and status not in ('cancelled','expired','no_show');

create or replace function private.allocate_booking(p_chamber_id uuid,p_date date,p_request_id uuid,p_family_name text default null,p_complaint text default null,p_visit_type text default null,p_preferred_serial int default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.profiles; c public.chambers; d public.profiles; sch public.schedules; a public.appointments;
 reserved int; cap int; serial int; slot int; duration int; slot_time text;
 today date=(now() at time zone 'Asia/Dhaka')::date; now_dhaka timestamp=(now() at time zone 'Asia/Dhaka');
 session_start timestamp; session_end timestamp; ahead int; eta timestamp;
begin
 select * into p from public.profiles where id=private.profile_id() and role='PATIENT';
 if p.id is null then raise exception 'Patient sign-in required'; end if;
 -- Yesterday is allowed only for an overnight session still running (checked
 -- against the schedule below); anything older is never bookable.
 if p_date<today-1 or p_date>today+365 or p_request_id is null then raise exception 'Select a valid appointment date'; end if;
 select * into c from public.chambers where id=p_chamber_id and status='active';
 if c.id is null then raise exception 'Chamber unavailable'; end if;
 perform pg_advisory_xact_lock(hashtextextended(c.doctor_id::text||p_date::text,0));
 update public.appointments set status='expired' where hospital_id=c.id and appointment_date=p_date and status in ('waiting','late') and (expires_at<=now() or (serial_fee_status='pending' and checkout_expires_at<=now()));
 select * into a from public.appointments where booking_owner_id=p.id and request_id=p_request_id;
 if a.id is not null then return to_jsonb(a); end if;
 select * into d from public.profiles where id=c.doctor_id and role='DOCTOR' and registration_status='approved' and not is_demo;
 if d.id is null then raise exception 'Doctor unavailable'; end if;
 select * into sch from public.schedules where chamber_id=c.id and lower(day_of_week) in (extract(dow from p_date)::int::text,lower(to_char(p_date,'Dy')),lower(trim(to_char(p_date,'Day')))) limit 1;
 if sch.id is null then raise exception 'No schedule for this date'; end if;
 session_start=p_date+sch.start_time::time;
 session_end=p_date+sch.end_time::time+case when sch.end_time::time<=sch.start_time::time then interval '1 day' else interval '0' end;
 if session_end<=now_dhaka then raise exception 'This chamber session has ended'; end if;
 if p_date<today and session_start::date>=today then raise exception 'Select a valid appointment date'; end if;
 p_family_name=nullif(trim(p_family_name),'');
 if length(coalesce(p_family_name,''))>120 then raise exception 'Patient name is too long'; end if;
 if exists(select 1 from public.appointments where doctor_id=d.id and appointment_date=p_date and patient_id=p.id::text and coalesce(lower(trim(family_member_name)),'')=coalesce(lower(p_family_name),'') and status in ('waiting','late','consulting')) then raise exception 'You already have an active booking with this doctor on this date'; end if;
 select coalesce(reserved_slots_count,0) into reserved from public.queue_sessions where doctor_id=d.id and hospital_id=c.id and session_date=p_date;
 reserved=coalesce(reserved,0); cap=least(c.daily_booking_limit,sch.max_patients);
 duration=coalesce(nullif(c.consultation_duration_minutes,0),15);
 if c.consultation_duration_minutes>0 then cap=least(cap,floor(extract(epoch from (session_end-session_start))/60/duration)::int); end if;
 if (select count(*) from public.appointments where doctor_id=d.id and hospital_id=c.id and appointment_date=p_date and booking_source='online' and status not in ('cancelled','expired','no_show') and not is_reserved)>=cap-reserved then raise exception 'Booking limit reached'; end if;
 select greatest(coalesce(max(serial_number),0)+1,reserved+1) into serial from public.appointments where doctor_id=d.id and hospital_id=c.id and appointment_date=p_date;
 select n into slot from generate_series(reserved+1,cap) n where not exists(select 1 from public.appointments where hospital_id=c.id and appointment_date=p_date and booking_source='online' and booking_slot_number=n and status not in ('cancelled','expired','no_show')) order by n limit 1;
 if slot is null then raise exception 'Booking limit reached'; end if;
 -- ETA from active patients ahead in service order. Completed/cancelled
 -- patients and late (deprioritised) patients do not delay a new on-time
 -- arrival; the ETA never exceeds the session end.
 select count(*) into ahead from public.appointments
  where hospital_id=c.id and appointment_date=p_date
    and status in ('waiting','consulting') and not is_reserved
    and serial_fee_status<>'pending';
 eta=least(greatest(session_start,least(now_dhaka,session_end))+ahead*duration*interval '1 minute',session_end);
 slot_time=to_char(eta,'HH24:MI');
 insert into public.appointments(patient_id,booking_owner_id,family_member_name,patient_name,patient_phone,patient_age,patient_gender,doctor_id,doctor_name,hospital_id,hospital_name,chamber_name,chamber_location,fee,appointment_date,appointment_time,status,serial_number,booking_slot_number,request_id,chief_complaint,visit_type)
 values(p.id::text,p.id,p_family_name,coalesce(p_family_name,p.full_name),coalesce(p.phone,''),p.age,p.gender,d.id,d.full_name,c.id,c.hospital_name,c.hospital_name,c.address,c.consultation_fee,p_date,slot_time,'waiting',serial,slot,p_request_id,left(p_complaint,2000),p_visit_type) returning * into a;
 return to_jsonb(a);
end $$;
revoke all on function private.allocate_booking(uuid,date,uuid,text,text,text,integer) from public,anon,authenticated;

-- Availability mirrors online capacity: walk-in/phone places are not
-- reported as taken online serials.
create or replace function public.booking_availability(p_chamber_id uuid,p_date date) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('closed',exists(select 1 from public.closed_chamber_sessions where chamber_id=p_chamber_id and session_date=p_date),
  'takenSerials',coalesce(jsonb_agg(booking_slot_number) filter(where booking_slot_number is not null),'[]'::jsonb),'count',count(*))
 from public.appointments where hospital_id=p_chamber_id and appointment_date=p_date and booking_source='online'
  and status not in ('cancelled','expired','no_show')
  and (status in ('consulting','completed') or (expires_at>now() and (serial_fee_status<>'pending' or checkout_expires_at>now())))
$$;
revoke all on function public.booking_availability(uuid,date) from public;
grant execute on function public.booking_availability(uuid,date) to anon,authenticated;

-- Expiry deadline for overnight sessions is after midnight, not the
-- morning of the session date.
create or replace function private.appointment_deadline(p_chamber uuid,p_date date) returns timestamptz language sql stable security definer set search_path='' as $$
 select coalesce((select max((p_date+s.end_time::time
    +case when s.end_time::time<=s.start_time::time then interval '1 day' else interval '0' end
    +interval '30 minutes') at time zone 'Asia/Dhaka')
  from public.schedules s where s.chamber_id=p_chamber
   and lower(s.day_of_week) in (extract(dow from p_date)::int::text,lower(to_char(p_date,'Dy')),lower(trim(to_char(p_date,'Day'))))),
  (p_date+1)::timestamp at time zone 'Asia/Dhaka')
$$;
revoke all on function private.appointment_deadline(uuid,date) from public,anon,authenticated;

-- Walk-ins during an overnight session, including after midnight when the
-- session started yesterday (appointment_date is the session start date).
create or replace function public.register_walk_in(p_chamber_id uuid,p_request_id uuid,p_name text,p_phone text,p_age int default null,p_gender text default null,p_slot int default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.chambers; d public.profiles; a public.appointments;
 today date=(now() at time zone 'Asia/Dhaka')::date; session_date date;
 slot int; serial int; sch public.schedules; cap int;
 now_dhaka timestamp=(now() at time zone 'Asia/Dhaka');
begin
 select * into c from public.chambers where id=p_chamber_id and status='active';
 if c.id is null or not private.can_manage_doctor(c.doctor_id,'manage_appointments') then raise exception 'Not authorized to register patients for this chamber'; end if;
 if p_request_id is null then raise exception 'A booking request ID is required'; end if;
 p_name=trim(p_name); p_phone=regexp_replace(trim(p_phone),'[ ()-]','','g');
 if p_name is null or length(p_name)<2 or length(p_name)>120 then raise exception 'Enter a patient name between 2 and 120 characters'; end if;
 if p_phone is null or p_phone !~ '^(\+?880|0)1[3-9][0-9]{8}$' then raise exception 'Enter a valid Bangladesh mobile number'; end if;
 if p_age is not null and (p_age<0 or p_age>130) then raise exception 'Age must be between 0 and 130'; end if;
 if p_gender is not null and p_gender not in ('Male','Female','Other') then raise exception 'Select a valid gender'; end if;
 perform pg_advisory_xact_lock(hashtextextended(c.doctor_id::text||today::text,0));
 perform pg_advisory_xact_lock(hashtextextended(c.doctor_id::text||(today-1)::text,0));
 select * into a from public.appointments where doctor_id=c.doctor_id and request_id=p_request_id;
 if a.id is not null then return to_jsonb(a); end if;
 -- Prefer the session starting today; fall back to a still-running overnight session.
 select * into sch from public.schedules where chamber_id=c.id and lower(day_of_week) in (extract(dow from today)::int::text,lower(to_char(today,'Dy')),lower(trim(to_char(today,'Day')))) limit 1;
 if sch.id is not null and now_dhaka>=today+sch.start_time::time
    and now_dhaka<today+sch.end_time::time+(case when sch.end_time::time<=sch.start_time::time then interval '1 day' else interval '0' end) then
  session_date=today;
 else
  select * into sch from public.schedules where chamber_id=c.id and lower(day_of_week) in (extract(dow from today-1)::int::text,lower(to_char(today-1,'Dy')),lower(trim(to_char(today-1,'Day')))) limit 1;
  if sch.id is not null and sch.end_time::time<=sch.start_time::time
     and now_dhaka>=(today-1)+sch.start_time::time
     and now_dhaka<(today-1)+sch.end_time::time+interval '1 day' then
   session_date=today-1;
  end if;
 end if;
 if session_date is null then
  if not exists(select 1 from public.schedules where chamber_id=c.id and lower(day_of_week) in (extract(dow from today)::int::text,lower(to_char(today,'Dy')),lower(trim(to_char(today,'Day')))))
     and not exists(select 1 from public.schedules where chamber_id=c.id and lower(day_of_week) in (extract(dow from today-1)::int::text,lower(to_char(today-1,'Dy')),lower(trim(to_char(today-1,'Day')))) and end_time::time<=start_time::time)
  then raise exception 'No chamber session is scheduled today'; end if;
  raise exception 'Walk-ins are accepted only during scheduled chamber hours';
 end if;
 cap=least(c.daily_booking_limit,sch.max_patients);
 if p_slot is not null and (p_slot<1 or p_slot>cap) then raise exception 'Choose a slot within the chamber capacity'; end if;
 if exists(
  select 1 from public.appointments q
  where q.doctor_id=c.doctor_id and q.hospital_id=c.id and q.appointment_date=session_date
    and q.status in ('waiting','late','consulting') and not coalesce(q.is_reserved,false)
    and right(regexp_replace(coalesce(q.patient_phone,''),'[^0-9]','','g'),11)=right(regexp_replace(p_phone,'[^0-9]','','g'),11)
    and lower(trim(coalesce(q.family_member_name,q.patient_name,'')))=lower(p_name)
 ) then raise exception 'This patient already has an active booking with this doctor at this chamber today'; end if;
 update public.appointments set status='cancelled',cancelled_by='doctor' where hospital_id=c.id and appointment_date=session_date and is_reserved and patient_id='RESERVED' and status in ('waiting','late') and (p_slot is null or booking_slot_number=p_slot);
 if (select count(*) from public.appointments where hospital_id=c.id and appointment_date=session_date and status in ('waiting','late','consulting') and not coalesce(is_reserved,false) and serial_fee_status<>'pending')>=cap then
  raise exception 'This chamber has reached its daily capacity';
 end if;
 if p_slot is not null then
  slot=p_slot;
  if exists(select 1 from public.appointments where hospital_id=c.id and appointment_date=session_date and booking_slot_number=slot and status not in ('cancelled','expired','no_show')) then raise exception 'That slot is already occupied. Choose another slot'; end if;
 else
  select n into slot from generate_series(1,cap) n where not exists(select 1 from public.appointments where hospital_id=c.id and appointment_date=session_date and booking_slot_number=n and status not in ('cancelled','expired','no_show')) order by n limit 1;
 end if;
 if slot is null then raise exception 'This chamber has reached its daily capacity'; end if;
 select coalesce(max(serial_number),0)+1 into serial from public.appointments where hospital_id=c.id and appointment_date=session_date;
 select * into d from public.profiles where id=c.doctor_id;
 insert into public.appointments(patient_id,patient_name,patient_phone,patient_age,patient_gender,doctor_id,doctor_name,hospital_id,hospital_name,chamber_name,chamber_location,fee,appointment_date,appointment_time,status,serial_number,booking_slot_number,request_id,arrival_time,is_reserved,is_visible_to_patient)
 values('walk-in-'||gen_random_uuid()::text,p_name,p_phone,p_age,p_gender,d.id,d.full_name,c.id,c.hospital_name,c.hospital_name,c.address,c.consultation_fee,session_date,'Walk-in','waiting',serial,slot,p_request_id,now(),false,true) returning * into a;
 return to_jsonb(a);
end $$;
revoke all on function public.register_walk_in(uuid,uuid,text,text,int,text,int) from public,anon;
grant execute on function public.register_walk_in(uuid,uuid,text,text,int,text,int) to authenticated;

-- ===========================================================================
-- 18. Every confirmed gateway receipt is stored first, then settled,
-- credited, or flagged for review. Previously a second payment (or one for
-- a free/credit/refunded booking) raised 'not awaiting payment' and stored
-- nothing, so real money could arrive with no record. Amount/currency
-- mismatch still raises before storing: that is not a confirmed receipt for
-- this booking, and storing it under the provider id would block the
-- corrected callback from settling.
-- ===========================================================================
-- Ledger rows need a patient; owner-less (walk-in/legacy) rows must not
-- crash the fee-event trigger.
create or replace function private.record_serial_fee_event() returns trigger language plpgsql security definer set search_path='' as $$
declare c public.chambers; start_at timestamptz; eligible boolean; cap int; month_start timestamptz;
begin
 if new.booking_owner_id is null then return new; end if;
 if tg_op='INSERT' then
  if nullif(current_setting('dococlock.reschedule_source',true),'') is not null then
   insert into public.serial_fee_ledger(patient_id,appointment_id,event) values(new.booking_owner_id,new.id,'rescheduled');
   return new;
  end if;
  if new.serial_fee_status in ('free','credit','pending','exempt') then insert into public.serial_fee_ledger(patient_id,appointment_id,event,amount,free_delta) values(new.booking_owner_id,new.id,new.serial_fee_status,case when new.serial_fee_status='credit' then -20 else 0 end,case when new.serial_fee_status='free' then 1 else 0 end); end if;
  return new;
 end if;
 if new.status=old.status then return new; end if;
 if new.status in ('cancelled','expired') and coalesce(new.cancelled_by,'')<>'rescheduled' and old.serial_fee_status in ('paid','credit','free') then
  select (new.appointment_date+s.start_time::time) at time zone 'Asia/Dhaka' into start_at from public.schedules s where s.chamber_id=new.hospital_id and lower(s.day_of_week) in (extract(dow from new.appointment_date)::int::text,lower(to_char(new.appointment_date,'Dy')),lower(trim(to_char(new.appointment_date,'Day')))) order by s.start_time limit 1;
  eligible=new.status='expired' or new.cancelled_by='doctor' or now()<=start_at-interval '2 hours';
  if eligible then
   insert into public.serial_fee_ledger(patient_id,appointment_id,event,amount,free_delta) values(new.booking_owner_id,new.id,'restored',case when old.serial_fee_status='free' then 0 else 20 end,case when old.serial_fee_status='free' then -1 else 0 end) on conflict do nothing;
   if found then update private.booking_accounts set credit_balance=credit_balance+case when old.serial_fee_status='free' then 0 else 20 end,free_used=greatest(0,free_used-case when old.serial_fee_status='free' then 1 else 0 end) where profile_id=new.booking_owner_id; end if;
  end if;
 end if;
 if new.status='completed' and new.booking_source='online' and new.serial_fee_status in ('paid','credit','free') then
  select * into c from public.chambers where id=new.hospital_id;
  if c.earning_assistant_id is null or not exists(select 1 from public.profiles where id=c.earning_assistant_id and parent_id=new.doctor_id and role='ASSISTANT' and registration_status='approved') then return new; end if;
  month_start=date_trunc('month',now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka';
  perform pg_advisory_xact_lock(hashtextextended(c.id::text||month_start::text,2));
  select promo_cap into cap from private.serial_pricing_settings where id;
  if new.serial_fee_status='free' and (select count(*) from public.assistant_earnings where chamber_id=c.id and funding='promotion' and completed_at>=month_start)>=cap then return new; end if;
  insert into public.assistant_earnings(appointment_id,doctor_id,chamber_id,assistant_id,funding) values(new.id,new.doctor_id,c.id,c.earning_assistant_id,case when new.serial_fee_status='free' then 'promotion' else 'patient_fee' end) on conflict do nothing;
 end if;
 return new;
end $$;
revoke all on function private.record_serial_fee_event() from public,anon,authenticated;

alter table private.gateway_receipts add column if not exists id uuid default gen_random_uuid();
alter table private.gateway_receipts add column if not exists disposition text not null default 'settled';
update private.gateway_receipts set id=gen_random_uuid() where id is null;
alter table private.gateway_receipts alter column id set not null;
do $$ declare r record; begin
 for r in select conname from pg_constraint
  where conrelid='private.gateway_receipts'::regclass and contype in ('p','u') loop
  execute format('alter table private.gateway_receipts drop constraint %I',r.conname);
 end loop;
end $$;
alter table private.gateway_receipts add primary key(id);
create unique index if not exists gateway_receipts_provider_appointment
 on private.gateway_receipts(provider_id,appointment_id);
create index if not exists gateway_receipts_appointment_idx
 on private.gateway_receipts(appointment_id);

create or replace function public.settle_serial_fee(p_appointment uuid,p_provider_id text,p_amount integer,p_currency text) returns void language plpgsql security definer set search_path='' as $$
declare a public.appointments; receipt uuid; credited boolean;
begin
 select * into a from public.appointments where id=p_appointment;
 if a.id is not null then perform pg_advisory_xact_lock(hashtextextended(a.doctor_id::text||a.appointment_date::text,0)); end if;
 select * into a from public.appointments where id=p_appointment for update;
 if a.id is null or p_amount<>20 or p_currency<>'BDT' or length(coalesce(p_provider_id,''))<4 then raise exception 'Payment details do not match the booking'; end if;
 if exists(select 1 from private.gateway_receipts where appointment_id=a.id and provider_id=p_provider_id) then return; end if;
 -- Store the confirmed receipt before any review/credit decision.
 insert into private.gateway_receipts(provider_id,appointment_id,amount,currency,disposition)
 values(p_provider_id,a.id,p_amount,p_currency,'received') returning id into receipt;
 if a.serial_fee_status='pending' and a.booking_owner_id is not null
    and a.status not in ('cancelled','expired')
    and coalesce(a.checkout_expires_at,now()+interval '1 minute')>now() then
  update public.appointments set serial_fee_status='paid',queue_position=(select coalesce(max(queue_position),0)+1 from public.appointments where hospital_id=a.hospital_id and appointment_date=a.appointment_date) where id=a.id;
  insert into public.serial_fee_ledger(patient_id,appointment_id,event,amount) values(a.booking_owner_id,a.id,'gateway_paid',20)
   on conflict(appointment_id,event) do nothing;
  update private.gateway_receipts set disposition='settled' where id=receipt;
  insert into public.notifications(recipient_id,title,body,type,link,metadata) values(a.booking_owner_id,'Serial confirmed','Serial #'||a.serial_number||' · Online serial fee ৳20 paid. Consultation fee remains payable at the chamber.','payment_confirmed','/patient/appointments',jsonb_build_object('appointment_id',a.id));
  return;
 end if;
 -- Late, duplicate, or otherwise risky payment: credit the patient's
 -- booking account when one exists; otherwise leave the receipt flagged
 -- for operator review. Never raise after storing, or the record would
 -- roll back with the callback.
 credited=false;
 if a.booking_owner_id is not null then
  update private.booking_accounts set credit_balance=credit_balance+20 where profile_id=a.booking_owner_id;
  credited=found;
 end if;
 if credited then
  insert into public.serial_fee_ledger(patient_id,appointment_id,event,amount)
  values(a.booking_owner_id,a.id,
   case when a.serial_fee_status='pending' and not exists(select 1 from public.serial_fee_ledger where appointment_id=a.id and event='late_payment_credit')
        then 'late_payment_credit' else 'duplicate_payment_credit_'||p_provider_id end,20)
  on conflict(appointment_id,event) do nothing;
  update private.gateway_receipts
   set disposition=case when a.serial_fee_status='pending' then 'late_credit' else 'duplicate_credit' end
   where id=receipt;
  insert into public.notifications(recipient_id,title,body,type,link,metadata)
  values(a.booking_owner_id,'Serial fee credited','Your ৳20 online serial fee was added as booking credit. It will be used automatically for a future online booking.','payment_credited','/patient/appointments',jsonb_build_object('appointment_id',a.id));
 else
  update private.gateway_receipts set disposition='review_no_booking_account' where id=receipt;
 end if;
 if a.serial_fee_status='pending' then
  update public.appointments set serial_fee_status='refunded',status=case when status='waiting' then 'expired' else status end where id=a.id;
 end if;
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data)
 values('appointments',a.id::text,'gateway_receipt_review','system',
        jsonb_build_object('provider_id',p_provider_id,'serial_fee_status',a.serial_fee_status,
                           'appointment_status',a.status,'credited',credited));
end $$;
revoke all on function public.settle_serial_fee(uuid,text,integer,text) from public,anon,authenticated;
grant execute on function public.settle_serial_fee(uuid,text,integer,text) to service_role;

notify pgrst,'reload schema';
commit;
