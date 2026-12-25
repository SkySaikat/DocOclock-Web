begin;
create table public.doctor_verifications (
 doctor_id uuid primary key references public.profiles(id),bmdc_number text not null,
 reviewed_by uuid not null references public.profiles(id),reviewed_at timestamptz not null default now(),
 evidence_reference text not null check(length(trim(evidence_reference))>=10),
 identity_matches boolean not null check(identity_matches),registration_current boolean not null check(registration_current),
 chamber_confirmed boolean not null check(chamber_confirmed),agreement_reference text not null check(length(trim(agreement_reference))>=4)
);
alter table public.doctor_verifications enable row level security;
grant select on public.doctor_verifications to authenticated;
create policy verification_evidence_read on public.doctor_verifications for select to authenticated using(doctor_id=private.profile_id() or private.is_admin());
create or replace function public.verify_doctor(p_doctor uuid,p_bmdc text,p_evidence text,p_agreement text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.is_admin() then raise exception 'Administrator verification required'; end if;
 if not exists(select 1 from public.profiles where id=p_doctor and role='DOCTOR' and bmdc_number=p_bmdc) then raise exception 'Doctor registration does not match'; end if;
 insert into public.doctor_verifications(doctor_id,bmdc_number,reviewed_by,evidence_reference,identity_matches,registration_current,chamber_confirmed,agreement_reference)
 values(p_doctor,p_bmdc,private.profile_id(),p_evidence,true,true,true,p_agreement)
 on conflict(doctor_id) do update set bmdc_number=excluded.bmdc_number,reviewed_by=excluded.reviewed_by,reviewed_at=now(),evidence_reference=excluded.evidence_reference,identity_matches=true,registration_current=true,chamber_confirmed=true,agreement_reference=excluded.agreement_reference;
 update public.profiles set registration_status='approved' where id=p_doctor;
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data) values('profiles',p_doctor::text,'doctor_verification_recorded',private.profile_id()::text,jsonb_build_object('bmdc',p_bmdc));
end $$;
revoke all on function public.verify_doctor(uuid,text,text,text) from public,anon;
grant execute on function public.verify_doctor(uuid,text,text,text) to authenticated;
create or replace view public.public_doctors with (security_barrier=true) as
 select id,full_name,role,registration_status,specialty,degrees,bmdc_number,image_url,experience_years,total_patients,
 coalesce((select round(avg(r.rating)::numeric,1) from public.doctor_reviews r where r.doctor_id=p.id),0) as rating,
 about,city,(select count(*) from public.doctor_reviews r where r.doctor_id=p.id) as review_count
 from public.profiles p where role='DOCTOR' and registration_status='approved' and not p.is_demo
 and exists(select 1 from public.doctor_verifications v where v.doctor_id=p.id and v.bmdc_number=p.bmdc_number);
create or replace function private.require_verified_doctor() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(new.is_reserved,false) and not exists(select 1 from public.public_doctors where id=new.doctor_id) then raise exception 'Doctor verification is incomplete. Online booking and walk-ins are unavailable'; end if;
 return new;
end $$;
revoke all on function private.require_verified_doctor() from public,anon,authenticated;
create trigger require_verified_doctor before insert on public.appointments for each row execute function private.require_verified_doctor();

-- Keep the allocation implementation private; every caller uses the validated family interface.
alter function public.book_appointment(uuid,date,uuid,text,text,text,integer) rename to allocate_booking;
alter function public.allocate_booking(uuid,date,uuid,text,text,text,integer) set schema private;
revoke all on function private.allocate_booking(uuid,date,uuid,text,text,text,integer) from public,anon,authenticated;
create function public.book_appointment(p_chamber_id uuid,p_date date,p_request_id uuid,p_family_name text default null,p_complaint text default null,p_visit_type text default null,p_preferred_serial int default null,p_family_phone text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare a jsonb; family_phone text;
begin
 select to_jsonb(b) into a from public.appointments b where b.booking_owner_id=private.profile_id() and b.request_id=p_request_id;
 if a is not null then return a; end if;
 if nullif(trim(p_family_name),'') is not null then
  family_phone=regexp_replace(trim(coalesce(p_family_phone,'')),'[ ()-]','','g');
  if family_phone !~ '^(\+?880|0)1[3-9][0-9]{8}$' then raise exception 'Enter a valid mobile number for the family patient'; end if;
 end if;
 a=private.allocate_booking(p_chamber_id,p_date,p_request_id,p_family_name,p_complaint,p_visit_type,p_preferred_serial);
 if family_phone is not null then
  update public.appointments set patient_phone=family_phone,patient_age=null,patient_gender=null where id=(a->>'id')::uuid;
  select to_jsonb(b) into a from public.appointments b where b.id=(a->>'id')::uuid;
 end if;
 return a;
end $$;
revoke all on function public.book_appointment(uuid,date,uuid,text,text,text,integer,text) from public,anon;
grant execute on function public.book_appointment(uuid,date,uuid,text,text,text,integer,text) to authenticated;
create or replace function public.reschedule_appointment(p_id uuid,p_date date,p_request_id uuid,p_preferred_serial int default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.appointments; result jsonb; previous_flag text;
begin
 select * into a from public.appointments where id=p_id;
 if a.id is null or not private.owns_appointment(a.id) then raise exception 'Appointment unavailable'; end if;
 perform pg_advisory_xact_lock(hashtextextended(a.doctor_id::text||least(a.appointment_date,p_date)::text,0));
 perform pg_advisory_xact_lock(hashtextextended(a.doctor_id::text||greatest(a.appointment_date,p_date)::text,0));
 select * into a from public.appointments where id=p_id for update;
 select to_jsonb(b) into result from public.appointments b where b.booking_owner_id=private.profile_id() and b.request_id=p_request_id;
 if result is not null then return result; end if;
 if a.serial_fee_status='pending' then raise exception 'Complete or cancel the pending payment before rescheduling'; end if;
 if a.status not in ('waiting','late') then raise exception 'Only waiting appointments can be rescheduled'; end if;
 if a.appointment_date=p_date and (p_preferred_serial is null or p_preferred_serial=a.booking_slot_number) then raise exception 'Choose a different date or slot'; end if;
 previous_flag=current_setting('dococlock.rescheduling',true);
 perform set_config('dococlock.rescheduling','on',true);
 perform set_config('dococlock.reschedule_source',a.id::text,true);
 update public.appointments set status='cancelled',cancelled_by='rescheduled' where id=a.id;
 result=public.book_appointment(a.hospital_id,p_date,p_request_id,a.family_member_name,a.chief_complaint,a.visit_type,p_preferred_serial,a.patient_phone);
 perform set_config('dococlock.reschedule_source','',true);
 -- If booking fails, the entire transaction rolls back, including the cancellation and notifications.
 perform set_config('dococlock.rescheduling',coalesce(previous_flag,''),true);
 insert into public.notifications(recipient_id,title,body,type,link,metadata)
 select recipient,'Appointment rescheduled',a.appointment_date||' → '||p_date||' · New queue number #'||(result->>'serial_number'),'appointment_rescheduled',case when recipient=a.doctor_id then '/doctor/appointments' else '/patient/appointments' end,jsonb_build_object('appointment_id',result->>'id','previous_appointment_id',a.id)
 from (select a.booking_owner_id as recipient union select a.doctor_id) r where recipient is not null;
 return result;
end $$;
notify pgrst,'reload schema';
commit;
