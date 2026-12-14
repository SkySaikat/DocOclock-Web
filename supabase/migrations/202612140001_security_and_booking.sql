-- Coordinated release: deploy auth-bridge + the new frontend before enabling these policies.
-- This migration is transactional. Existing patient records and legacy password hashes are preserved.
begin;
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, anon, service_role;
create table if not exists private.policy_backup_20261214 as select * from pg_policies where schemaname in ('public','storage');
revoke all on private.policy_backup_20261214 from public, anon, authenticated;

create table if not exists private.appointment_backup_20261214 as select * from public.appointments;
create table if not exists private.bucket_backup_20261214 as select id,public from storage.buckets;
revoke all on private.appointment_backup_20261214,private.bucket_backup_20261214 from public,anon,authenticated;
alter table public.profiles add column if not exists parent_id uuid references public.profiles(id);
alter table public.profiles add column if not exists permissions jsonb default '{}';
alter table public.profiles add column if not exists id_photo_url text;
alter table public.profiles add column if not exists auth_user_id uuid unique references auth.users(id);
alter table public.chambers add column if not exists consultation_duration_minutes integer not null default 15;
alter table public.appointments add column if not exists booking_owner_id uuid references public.profiles(id);
alter table public.appointments add column if not exists family_member_name text;
alter table public.appointments add column if not exists payment_status text not null default 'unpaid';
alter table public.appointments add column if not exists chief_complaint text;
alter table public.appointments add column if not exists visit_type text;
alter table public.appointments add column if not exists request_id uuid;
update public.appointments a set booking_owner_id=p.id from public.profiles p where a.patient_id=p.id::text and a.booking_owner_id is null;
-- Do not guess ownership of historical family-* records. An administrator must link them after verification.
update public.appointments set status='expired' where appointment_date < (now() at time zone 'Asia/Dhaka')::date and status in ('waiting','late','consulting');

create or replace function private.profile_id() returns uuid language sql stable security definer set search_path='' as $$
 select id from public.profiles where auth_user_id=auth.uid() and registration_status='approved' limit 1
$$;
create or replace function private.is_admin() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=private.profile_id() and role='SUPER_ADMIN')
$$;
create or replace function private.can_manage_doctor(d uuid, permission text default 'manage_queue') returns boolean language sql stable security definer set search_path='' as $$
 select private.is_admin() or exists(select 1 from public.profiles p where p.id=private.profile_id() and
 ((p.role='DOCTOR' and p.id=d) or (p.role='ASSISTANT' and p.parent_id=d and p.permissions->>permission='true')))
$$;
create or replace function private.owns_hospital(h uuid) returns boolean language sql stable security definer set search_path='' as $$
 select private.is_admin() or exists(select 1 from public.hospitals where id=h and owner_id=private.profile_id())
$$;
create or replace function private.owns_appointment(a uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.appointments where id=a and (booking_owner_id=private.profile_id() or patient_id=private.profile_id()::text))
$$;

-- Remove permissive legacy policies. RLS is deny-by-default, including on optional modules.
do $$ declare r record; begin
 for r in select tablename,policyname from pg_policies where schemaname='public' loop
  execute format('drop policy %I on public.%I', r.policyname,r.tablename);
 end loop;
 for r in select tablename from pg_tables where schemaname='public' loop
  execute format('alter table public.%I enable row level security',r.tablename);
  execute format('revoke all on public.%I from anon, authenticated',r.tablename);
  execute format('grant select,insert,update,delete on public.%I to authenticated',r.tablename);
  if r.tablename not in ('profiles','appointments','prescriptions','prescription_medicines','email_otps','login_attempts','audit_logs','notifications') then
   execute format('create policy admin_access on public.%I for all to authenticated using (private.is_admin()) with check (private.is_admin())',r.tablename);
  end if;
 end loop;
 -- Old security-definer functions must not bypass the new policies.
 for r in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef loop
  execute format('revoke execute on function %s from public,anon,authenticated',r.signature);
 end loop;
end $$;

-- Password hashes, identity documents and personal contact information are never public doctor data.
create or replace view public.public_doctors with (security_barrier=true) as
 select id, full_name, role, registration_status, specialty, degrees, bmdc_number, image_url,
 experience_years,total_patients,
 coalesce((select round(avg(r.rating)::numeric,1) from public.doctor_reviews r where r.doctor_id=p.id),0) as rating,
 about,city from public.profiles p where role='DOCTOR' and registration_status='approved';
grant select on public.public_doctors to anon,authenticated;
revoke all on public.profiles from anon,authenticated;
grant select(id,auth_user_id,full_name,role,registration_status,email,phone,bmdc_number,age,gender,relationship,specialty,degrees,image_url,experience_years,total_patients,rating,about,city,branch_id,parent_id,permissions,created_at,updated_at,id_photo_url) on public.profiles to authenticated;
grant update(full_name,phone,age,gender,relationship,specialty,degrees,image_url,experience_years,about,city) on public.profiles to authenticated;
create policy own_profile on public.profiles for select to authenticated using(auth_user_id=auth.uid() or private.is_admin() or (role='ASSISTANT' and parent_id=private.profile_id()) or (role='DOCTOR' and private.can_manage_doctor(id)));
create policy edit_own_profile on public.profiles for update to authenticated using(auth_user_id=auth.uid()) with check(auth_user_id=auth.uid());

-- These contain only public directory/catalogue content.
do $$ declare t text; begin
 foreach t in array array['hospitals','hospital_branches','hospital_sectors','chambers','schedules','doctor_hospitals','medicines','doctor_reviews'] loop
  execute format('grant select on public.%I to anon',t);
  execute format('create policy public_read on public.%I for select to anon,authenticated using (true)',t);
 end loop;
 foreach t in array array['hero_banners','health_packages'] loop
  if to_regclass('public.'||t) is not null then
   execute format('grant select on public.%I to anon',t);
   execute format('create policy published_read on public.%I for select to anon,authenticated using(is_active)',t);
  end if;
 end loop;
 foreach t in array array['blog_posts','news_blogs'] loop
  if to_regclass('public.'||t) is not null then
   execute format('grant select on public.%I to anon',t);
   execute format('create policy published_read on public.%I for select to anon,authenticated using(is_published)',t);
  end if;
 end loop;
 if to_regclass('public.theme_settings') is not null then
  grant select on public.theme_settings to anon;
  create policy public_theme on public.theme_settings for select to anon,authenticated using(true);
 end if;
end $$;
create policy chamber_owner on public.chambers for all to authenticated using(private.can_manage_doctor(doctor_id,'manage_appointments')) with check(private.can_manage_doctor(doctor_id,'manage_appointments'));
create policy schedule_owner on public.schedules for all to authenticated using(exists(select 1 from public.chambers c where c.id=chamber_id and private.can_manage_doctor(c.doctor_id,'manage_appointments'))) with check(exists(select 1 from public.chambers c where c.id=chamber_id and private.can_manage_doctor(c.doctor_id,'manage_appointments')));
create policy hospital_owner on public.hospitals for all to authenticated using(private.owns_hospital(id)) with check(owner_id=private.profile_id() or private.is_admin());
create policy branch_owner on public.hospital_branches for all to authenticated using(private.owns_hospital(hospital_id)) with check(private.owns_hospital(hospital_id));
create policy sector_owner on public.hospital_sectors for all to authenticated using(private.owns_hospital(hospital_id)) with check(private.owns_hospital(hospital_id));
create policy request_owner on public.chamber_requests for select to authenticated using(doctor_id=private.profile_id() or private.owns_hospital(hospital_id));
create policy request_insert on public.chamber_requests for insert to authenticated with check(doctor_id=private.profile_id() and status='pending' and reviewed_by is null);
create policy request_review on public.chamber_requests for update to authenticated using(private.owns_hospital(hospital_id)) with check(private.owns_hospital(hospital_id));

create policy appointment_read on public.appointments for select to authenticated using(booking_owner_id=private.profile_id() or patient_id=private.profile_id()::text or private.can_manage_doctor(doctor_id,'manage_appointments') or private.can_manage_doctor(doctor_id,'manage_queue'));
-- Patients book/cancel only through transactional RPCs; they cannot set fees, status or other people's IDs.
create policy appointment_staff_insert on public.appointments for insert to authenticated with check(private.can_manage_doctor(doctor_id,'manage_appointments'));
create policy appointment_staff_update on public.appointments for update to authenticated using(private.can_manage_doctor(doctor_id,'manage_queue')) with check(private.can_manage_doctor(doctor_id,'manage_queue'));
create policy queue_read on public.queue_sessions for select to authenticated using(private.can_manage_doctor(doctor_id) or exists(select 1 from public.appointments a where a.doctor_id=queue_sessions.doctor_id and a.hospital_id=queue_sessions.hospital_id and a.appointment_date=queue_sessions.session_date and (a.booking_owner_id=private.profile_id() or a.patient_id=private.profile_id()::text)));
create policy queue_write on public.queue_sessions for all to authenticated using(private.can_manage_doctor(doctor_id)) with check(private.can_manage_doctor(doctor_id));
create policy rx_read on public.prescriptions for select to authenticated using(doctor_id=private.profile_id() or patient_id=private.profile_id()::text or private.owns_appointment(appointment_id));
create policy rx_insert on public.prescriptions for insert to authenticated with check(doctor_id=private.profile_id() and exists(select 1 from public.appointments a where a.id=appointment_id and a.doctor_id=private.profile_id() and a.patient_id=prescriptions.patient_id and a.hospital_id=prescriptions.hospital_id));
create policy rx_medicine_read on public.prescription_medicines for select to authenticated using(exists(select 1 from public.prescriptions r where r.id=prescription_id));
create policy rx_medicine_insert on public.prescription_medicines for insert to authenticated with check(exists(select 1 from public.prescriptions r where r.id=prescription_id and r.doctor_id=private.profile_id()));
create policy own_medicines on public.user_medicines for all to authenticated using(patient_id=private.profile_id()::text) with check(patient_id=private.profile_id()::text);
create policy own_notifications on public.notifications for select to authenticated using(recipient_id=private.profile_id());
revoke update on public.notifications from authenticated;
grant update(is_read) on public.notifications to authenticated;
create policy read_notification on public.notifications for update to authenticated using(recipient_id=private.profile_id()) with check(recipient_id=private.profile_id());
-- Only server-triggered notifications may be inserted; patients cannot impersonate a clinic.
create policy audit_admin on public.audit_logs for select to authenticated using(private.is_admin());
create policy review_insert on public.doctor_reviews for insert to authenticated with check(patient_id=private.profile_id() and rating between 1 and 5 and exists(select 1 from public.appointments a where a.patient_id=private.profile_id()::text and a.doctor_id=doctor_reviews.doctor_id and a.status='completed'));
do $$ begin
 if to_regclass('public.patient_reports') is not null then
  create policy own_report on public.patient_reports for all to authenticated using(patient_id=private.profile_id()) with check(patient_id=private.profile_id());
 end if;
 if to_regclass('public.contact_inquiries') is not null then
  create policy own_inquiry on public.contact_inquiries for all to authenticated using(patient_id=private.profile_id()) with check(patient_id=private.profile_id());
 end if;
 if to_regclass('public.pharmacy_orders') is not null then
  create policy own_pharmacy_order on public.pharmacy_orders for select to authenticated using(patient_id=private.profile_id()::text or doctor_id=private.profile_id());
 end if;
end $$;

-- Secure profile attachment: only a verified Supabase email may claim an existing account.
create or replace function public.ensure_my_profile() returns jsonb language plpgsql security definer set search_path='' as $$
declare u auth.users; p public.profiles;
begin
 select * into u from auth.users where id=auth.uid();
 if u.id is null or u.email_confirmed_at is null then raise exception 'Verified sign-in required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(lower(u.email),0));
 select * into p from public.profiles where auth_user_id=u.id;
 if p.id is null then
  select * into p from public.profiles where lower(email)=lower(u.email) for update;
  if p.id is not null then
   if p.auth_user_id is not null and p.auth_user_id<>u.id then raise exception 'Account already linked'; end if;
   update public.profiles set auth_user_id=u.id where id=p.id returning * into p;
  else
   insert into public.profiles(auth_user_id,email,full_name,role,registration_status,relationship)
    values(u.id,u.email,coalesce(nullif(u.raw_user_meta_data->>'full_name',''),split_part(u.email,'@',1)),'PATIENT','approved','Self') returning * into p;
  end if;
 end if;
 return to_jsonb(p)-'password'-'id_photo_url';
end $$;
revoke all on function public.ensure_my_profile() from public,anon;
grant execute on function public.ensure_my_profile() to authenticated;

create or replace function public.complete_registration(p_data jsonb,p_role text) returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.profiles;
begin
 perform public.ensure_my_profile();
 select * into p from public.profiles where auth_user_id=auth.uid() for update;
 if p.role<>'PATIENT' or p_role not in ('PATIENT','DOCTOR') then raise exception 'Registration not available'; end if;
 if length(trim(p_data->>'name')) not between 2 and 120 then raise exception 'Enter your full name'; end if;
 if p_role='DOCTOR' and nullif(trim(p_data->>'bmdcNumber'),'') is null then raise exception 'BMDC number required'; end if;
 update public.profiles set full_name=trim(p_data->>'name'), phone=nullif(p_data->>'phone',''),age=nullif(p_data->>'age','')::int,
  gender=p_data->>'gender',role=p_role,registration_status=case when p_role='DOCTOR' then 'pending' else 'approved' end,
  bmdc_number=case when p_role='DOCTOR' then trim(p_data->>'bmdcNumber') else null end,
  specialty=p_data->>'specialty',degrees=p_data->>'degrees',rating=0
  where id=p.id returning * into p;
 return to_jsonb(p)-'password'-'id_photo_url';
end $$;
revoke all on function public.complete_registration(jsonb,text) from public,anon;
grant execute on function public.complete_registration(jsonb,text) to authenticated;

-- Fail the migration rather than deleting or silently changing duplicate current bookings.
create unique index if not exists appointments_one_active_patient on public.appointments(doctor_id,appointment_date,patient_id,coalesce(lower(trim(family_member_name)),'')) where status in ('waiting','consulting','late') and not is_reserved;
create unique index if not exists appointments_active_serial on public.appointments(doctor_id,hospital_id,appointment_date,serial_number) where status not in ('cancelled','expired','no_show');
create unique index if not exists appointments_one_consulting on public.appointments(doctor_id,appointment_date) where status='consulting';
create unique index if not exists appointments_request_once on public.appointments(booking_owner_id,request_id) where request_id is not null;

create or replace function private.guard_appointment() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.payment_status not in ('paid','unpaid') or new.status not in ('waiting','late','consulting','completed','cancelled','expired','no_show') then raise exception 'Invalid appointment state'; end if;
 if tg_op='UPDATE' then
  if old.is_reserved and old.patient_id='RESERVED' and not new.is_reserved and private.can_manage_doctor(old.doctor_id,'manage_appointments') then
   -- A clinician may attach a walk-in to an unassigned reserved slot, once.
   old.patient_id=new.patient_id;
  end if;
  if (new.doctor_id,new.hospital_id,new.appointment_date,new.serial_number,new.patient_id,new.booking_owner_id,new.fee) is distinct from (old.doctor_id,old.hospital_id,old.appointment_date,old.serial_number,old.patient_id,old.booking_owner_id,old.fee) then raise exception 'Booking identity is immutable; cancel and rebook'; end if;
  if old.status<>new.status and not (
    (old.status in ('waiting','late') and new.status in ('waiting','late','consulting','cancelled','expired','no_show')) or
    (old.status='consulting' and new.status in ('completed','expired'))
  ) then raise exception 'Invalid appointment transition'; end if;
  if new.status='consulting' and old.status<>'consulting' then new.consultation_start_time=now(); end if;
  if new.status='completed' and old.status<>'completed' then new.completed_at=now(); new.consultation_end_time=now(); end if;
  if new.status='cancelled' and old.status<>'cancelled' then new.cancelled_at=now(); end if;
 end if;
 return new;
end $$;
drop trigger if exists guard_appointment on public.appointments;
create trigger guard_appointment before insert or update on public.appointments for each row execute function private.guard_appointment();

create or replace function public.book_appointment(p_chamber_id uuid,p_date date,p_request_id uuid,p_family_name text default null,p_complaint text default null,p_visit_type text default null,p_preferred_serial int default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.profiles; c public.chambers; d public.profiles; sch public.schedules; a public.appointments; reserved int; cap int; serial int;
begin
 select * into p from public.profiles where id=private.profile_id() and role='PATIENT';
 if p.id is null then raise exception 'Patient sign-in required'; end if;
 if p_date<(now() at time zone 'Asia/Dhaka')::date or p_date>(now() at time zone 'Asia/Dhaka')::date+365 or p_request_id is null then raise exception 'Select a valid appointment date'; end if;
 -- One lock per doctor/day also serializes duplicates across different chambers.
 select * into c from public.chambers where id=p_chamber_id and status='active';
 if c.id is null then raise exception 'Chamber unavailable'; end if;
 perform pg_advisory_xact_lock(hashtextextended(c.doctor_id::text||p_date::text,0));
 select * into a from public.appointments where booking_owner_id=p.id and request_id=p_request_id;
 if a.id is not null then return to_jsonb(a); end if;
 select * into d from public.profiles where id=c.doctor_id and role='DOCTOR' and registration_status='approved';
 if d.id is null then raise exception 'Doctor unavailable'; end if;
 select * into sch from public.schedules where chamber_id=c.id and lower(day_of_week) in (extract(dow from p_date)::int::text,lower(to_char(p_date,'Dy')),lower(trim(to_char(p_date,'Day')))) limit 1;
 if sch.id is null then raise exception 'No schedule for this date'; end if;
 if p_date=(now() at time zone 'Asia/Dhaka')::date and (p_date+sch.end_time::time) <= (now() at time zone 'Asia/Dhaka') then raise exception 'This chamber session has ended'; end if;
 p_family_name=nullif(trim(p_family_name),'');
 if length(coalesce(p_family_name,''))>120 then raise exception 'Patient name is too long'; end if;
 if exists(select 1 from public.appointments where doctor_id=d.id and appointment_date=p_date and patient_id=p.id::text and coalesce(lower(trim(family_member_name)),'')=coalesce(lower(p_family_name),'') and status in ('waiting','late','consulting')) then raise exception 'You already have an active booking with this doctor on this date'; end if;
 select coalesce(reserved_slots_count,0) into reserved from public.queue_sessions where doctor_id=d.id and hospital_id=c.id and session_date=p_date;
 reserved=coalesce(reserved,0); cap=least(c.daily_booking_limit,sch.max_patients);
 if (select count(*) from public.appointments where doctor_id=d.id and hospital_id=c.id and appointment_date=p_date and status not in ('cancelled','expired','no_show') and not is_reserved)>=cap-reserved then raise exception 'Booking limit reached'; end if;
 -- Never reuse a cancelled/completed serial: it remains meaningful in messages and audit history.
 select greatest(coalesce(max(serial_number),0)+1,reserved+1) into serial from public.appointments where doctor_id=d.id and hospital_id=c.id and appointment_date=p_date;
 if p_preferred_serial is not null then
  if p_preferred_serial<serial or p_preferred_serial>cap then raise exception 'That time slot is no longer available'; end if;
  serial=p_preferred_serial;
 end if;
 insert into public.appointments(patient_id,booking_owner_id,family_member_name,patient_name,patient_phone,patient_age,patient_gender,doctor_id,doctor_name,hospital_id,hospital_name,chamber_name,chamber_location,fee,appointment_date,appointment_time,status,serial_number,request_id,chief_complaint,visit_type)
 values(p.id::text,p.id,p_family_name,coalesce(p_family_name,p.full_name),coalesce(p.phone,''),p.age,p.gender,d.id,d.full_name,c.id,c.hospital_name,c.hospital_name,c.address,c.consultation_fee,p_date,sch.start_time||' - '||sch.end_time,'waiting',serial,p_request_id,left(p_complaint,2000),p_visit_type) returning * into a;
 return to_jsonb(a);
end $$;
revoke all on function public.book_appointment(uuid,date,uuid,text,text,text,int) from public,anon;
grant execute on function public.book_appointment(uuid,date,uuid,text,text,text,int) to authenticated;

create or replace function public.cancel_appointment(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare a public.appointments;
begin
 select * into a from public.appointments where id=p_id for update;
 if a.id is null or not (private.owns_appointment(a.id) or private.can_manage_doctor(a.doctor_id,'manage_appointments')) then raise exception 'Appointment unavailable'; end if;
 if a.status='cancelled' then return; end if;
 if a.status not in ('waiting','late') then raise exception 'This appointment can no longer be cancelled'; end if;
 update public.appointments set status='cancelled',cancelled_by=case when private.owns_appointment(a.id) then 'patient' else 'doctor' end where id=p_id;
end $$;
revoke all on function public.cancel_appointment(uuid) from public,anon;
grant execute on function public.cancel_appointment(uuid) to authenticated;

create or replace function public.queue_snapshot(p_appointment_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a public.appointments; result jsonb;
begin
 select * into a from public.appointments where id=p_appointment_id;
 if a.id is null or not (private.owns_appointment(a.id) or private.can_manage_doctor(a.doctor_id)) then raise exception 'Queue unavailable'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'doctorId',q.doctor_id,'hospitalId',q.hospital_id,'date',q.appointment_date,'time',q.appointment_time,'status',q.status,'serialNumber',q.serial_number,'patientId',case when q.id=a.id then q.patient_id else '' end,'patientName',case when q.id=a.id then q.patient_name else 'Patient' end,'isVisibleToPatient',q.is_visible_to_patient,'consultationStartTime',extract(epoch from q.consultation_start_time)*1000)), '[]'::jsonb) into result
 from public.appointments q where q.doctor_id=a.doctor_id and q.hospital_id=a.hospital_id and q.appointment_date=a.appointment_date;
 return result;
end $$;
revoke all on function public.queue_snapshot(uuid) from public,anon;
grant execute on function public.queue_snapshot(uuid) to authenticated;
create or replace function public.booking_availability(p_chamber_id uuid,p_date date) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('takenSerials',coalesce(jsonb_agg(serial_number),'[]'::jsonb),'count',count(*) filter(where status not in ('cancelled','expired','no_show'))) from public.appointments where hospital_id=p_chamber_id and appointment_date=p_date
$$;
revoke all on function public.booking_availability(uuid,date) from public;
grant execute on function public.booking_availability(uuid,date) to anon,authenticated;

create or replace function private.appointment_notification() returns trigger language plpgsql security definer set search_path='' as $$
declare title_text text; event_type text;
begin
 if tg_op='INSERT' then title_text='Appointment confirmed'; event_type='appointment_booked';
 elsif new.status=old.status then return new;
 else title_text='Appointment '||new.status; event_type='appointment_'||new.status; end if;
 if new.booking_owner_id is not null then
  insert into public.notifications(recipient_id,title,body,type,link,metadata) values(new.booking_owner_id,title_text,'Serial #'||new.serial_number||' · '||new.appointment_date||' · '||new.hospital_name,event_type,'/patient/appointments',jsonb_build_object('appointment_id',new.id));
 end if;
 insert into public.notifications(recipient_id,title,body,type,link,metadata) values(new.doctor_id,title_text,'Serial #'||new.serial_number||' · '||new.appointment_date,event_type,'/doctor/appointments',jsonb_build_object('appointment_id',new.id));
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data) values('appointments',new.id::text,event_type,coalesce(private.profile_id()::text,'system'),jsonb_build_object('status',new.status,'serial',new.serial_number));
 return new;
end $$;
drop trigger if exists appointment_notification on public.appointments;
create trigger appointment_notification after insert or update on public.appointments for each row execute function private.appointment_notification();

-- Secure storage writes. Public ID documents/medical reports must become private.
do $$ declare r record; begin
 for r in select policyname from pg_policies where schemaname='storage' and tablename='objects' loop
  execute format('drop policy %I on storage.objects',r.policyname);
 end loop;
end $$;
update storage.buckets set public=false where id not in ('avatars','hero-images','illustrations');
create policy public_assets on storage.objects for select to anon,authenticated using(bucket_id in ('avatars','hero-images','illustrations'));
create policy own_assets on storage.objects for all to authenticated using(bucket_id in ('avatars','doctor-id-photos','patient-reports') and (storage.foldername(name))[1]=private.profile_id()::text) with check(bucket_id in ('avatars','doctor-id-photos','patient-reports') and (storage.foldername(name))[1]=private.profile_id()::text);
create policy admin_assets on storage.objects for all to authenticated using(private.is_admin()) with check(private.is_admin());

-- Functions in private schemas are not PostgREST endpoints, but restrict invocation anyway.
revoke all on all functions in schema private from public;
grant execute on function private.profile_id(), private.is_admin(), private.can_manage_doctor(uuid,text), private.owns_hospital(uuid), private.owns_appointment(uuid) to authenticated,anon,service_role;
notify pgrst,'reload schema';
commit;
