begin;

-- Hide only unchanged, unclaimed seed fixtures. Preserve accounts and their audit history.
alter table public.profiles add column if not exists is_demo boolean not null default false;
update public.profiles set is_demo=true where auth_user_id is null and (
 (id='efcafe7e-aa11-4822-a123-4b1aec2ad2ff' and full_name='Dr. Sarah Rahman' and bmdc_number='BMDC-2001-SR') or
 (id='bc2d3e4f-5678-90ab-cdef-123456789012' and full_name='Dr. Ariful Islam' and bmdc_number='BMDC-2004-AI') or
 (id='de3f4a5b-6789-01bc-def0-234567890123' and full_name='Dr. Nusrat Jahan' and bmdc_number='BMDC-2006-NJ'));

create or replace view public.public_doctors with (security_barrier=true) as
 select id, full_name, role, registration_status, specialty, degrees, bmdc_number, image_url,
 experience_years,total_patients,
 coalesce((select round(avg(r.rating)::numeric,1) from public.doctor_reviews r where r.doctor_id=p.id),0) as rating,
 about,city from public.profiles p where role='DOCTOR' and registration_status='approved' and not p.is_demo;
create or replace function public.book_appointment(p_chamber_id uuid,p_date date,p_request_id uuid,p_family_name text default null,p_complaint text default null,p_visit_type text default null,p_preferred_serial int default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.profiles; c public.chambers; d public.profiles; sch public.schedules; a public.appointments; reserved int; cap int; serial int; slot int; duration int; slot_time text;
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
 select * into d from public.profiles where id=c.doctor_id and role='DOCTOR' and registration_status='approved' and not is_demo;
 if d.id is null then raise exception 'Doctor unavailable'; end if;
 select * into sch from public.schedules where chamber_id=c.id and lower(day_of_week) in (extract(dow from p_date)::int::text,lower(to_char(p_date,'Dy')),lower(trim(to_char(p_date,'Day')))) limit 1;
 if sch.id is null then raise exception 'No schedule for this date'; end if;
 if p_date=(now() at time zone 'Asia/Dhaka')::date and (p_date+sch.end_time::time) <= (now() at time zone 'Asia/Dhaka') then raise exception 'This chamber session has ended'; end if;
 p_family_name=nullif(trim(p_family_name),'');
 if length(coalesce(p_family_name,''))>120 then raise exception 'Patient name is too long'; end if;
 if exists(select 1 from public.appointments where doctor_id=d.id and appointment_date=p_date and patient_id=p.id::text and coalesce(lower(trim(family_member_name)),'')=coalesce(lower(p_family_name),'') and status in ('waiting','late','consulting')) then raise exception 'You already have an active booking with this doctor on this date'; end if;
 select coalesce(reserved_slots_count,0) into reserved from public.queue_sessions where doctor_id=d.id and hospital_id=c.id and session_date=p_date;
 reserved=coalesce(reserved,0); cap=least(c.daily_booking_limit,sch.max_patients);
 duration=coalesce(nullif(c.consultation_duration_minutes,0),15);
 if c.consultation_duration_minutes>0 then cap=least(cap,floor(extract(epoch from (sch.end_time::time-sch.start_time::time))/60/duration)::int); end if;
 if (select count(*) from public.appointments where doctor_id=d.id and hospital_id=c.id and appointment_date=p_date and status not in ('cancelled','expired','no_show') and not is_reserved)>=cap-reserved then raise exception 'Booking limit reached'; end if;
 -- Never reuse a cancelled/completed serial: it remains meaningful in messages and audit history.
 select greatest(coalesce(max(serial_number),0)+1,reserved+1) into serial from public.appointments where doctor_id=d.id and hospital_id=c.id and appointment_date=p_date;
 -- A booking place is reusable; its serial remains a stable history identifier.
 if p_preferred_serial is not null then
  slot=p_preferred_serial;
  if c.consultation_duration_minutes>0 and p_date+sch.start_time::time+(slot-1)*duration*interval '1 minute' <= (now() at time zone 'Asia/Dhaka') then raise exception 'That appointment time has passed. Choose a later slot'; end if;
  if slot<=reserved or slot>cap or exists(select 1 from public.appointments where hospital_id=c.id and appointment_date=p_date and booking_slot_number=slot and status not in ('cancelled','expired','no_show')) then raise exception 'That time slot is no longer available'; end if;
 else
  select n into slot from generate_series(reserved+1,cap) n where (coalesce(c.consultation_duration_minutes,0)=0 or p_date+sch.start_time::time+(n-1)*duration*interval '1 minute' > (now() at time zone 'Asia/Dhaka')) and not exists(select 1 from public.appointments where hospital_id=c.id and appointment_date=p_date and booking_slot_number=n and status not in ('cancelled','expired','no_show')) order by n limit 1;
  if slot is null then raise exception 'No future time slots remain. Choose another date'; end if;
 end if;
 slot_time=case when c.consultation_duration_minutes>0 then to_char(sch.start_time::time+(slot-1)*duration*interval '1 minute','HH24:MI') else sch.start_time||' - '||sch.end_time end;
 insert into public.appointments(patient_id,booking_owner_id,family_member_name,patient_name,patient_phone,patient_age,patient_gender,doctor_id,doctor_name,hospital_id,hospital_name,chamber_name,chamber_location,fee,appointment_date,appointment_time,status,serial_number,booking_slot_number,request_id,chief_complaint,visit_type)
 values(p.id::text,p.id,p_family_name,coalesce(p_family_name,p.full_name),coalesce(p.phone,''),p.age,p.gender,d.id,d.full_name,c.id,c.hospital_name,c.hospital_name,c.address,c.consultation_fee,p_date,slot_time,'waiting',serial,slot,p_request_id,left(p_complaint,2000),p_visit_type) returning * into a;
 return to_jsonb(a);
end $$;
-- Snapshot the session deadline so later schedule edits cannot silently move existing bookings.
-- Waiting/late appointments expire 30 minutes after closing. In-progress care is never auto-completed.
alter table public.appointments add column if not exists expires_at timestamptz;
create or replace function private.appointment_deadline(p_chamber uuid,p_date date) returns timestamptz language sql stable security definer set search_path='' as $$
 select coalesce((select (p_date+s.end_time::time+interval '30 minutes') at time zone 'Asia/Dhaka' from public.schedules s where s.chamber_id=p_chamber and lower(s.day_of_week) in (extract(dow from p_date)::int::text,lower(to_char(p_date,'Dy')),lower(trim(to_char(p_date,'Day')))) order by s.end_time desc limit 1),(p_date+1)::timestamp at time zone 'Asia/Dhaka')
$$;
revoke all on function private.appointment_deadline(uuid,date) from public,anon,authenticated;
update public.appointments set expires_at=private.appointment_deadline(hospital_id,appointment_date) where expires_at is null;
create or replace function private.set_appointment_deadline() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then new.expires_at=private.appointment_deadline(new.hospital_id,new.appointment_date);
 elsif new.expires_at is distinct from old.expires_at then raise exception 'Appointment deadline is managed by the server'; end if;
 return new;
end $$;
revoke all on function private.set_appointment_deadline() from public,anon,authenticated;
create trigger set_appointment_deadline before insert or update on public.appointments for each row execute function private.set_appointment_deadline();
create index if not exists appointments_pending_expiry on public.appointments(expires_at) where status in ('waiting','late');
create or replace function private.expire_appointments(p_now timestamptz default now(),p_profile uuid default null) returns void language plpgsql security definer set search_path='' as $$
begin
 update public.appointments a set status='expired' where a.status in ('waiting','late') and a.expires_at<=p_now
 and (p_profile is null or a.patient_id=p_profile::text or a.booking_owner_id=p_profile or private.can_manage_doctor(a.doctor_id));
end $$;
revoke all on function private.expire_appointments(timestamptz,uuid) from public,anon,authenticated;
create or replace function public.refresh_appointment_expiry() returns void language plpgsql security definer set search_path='' as $$
begin
 if private.profile_id() is null then raise exception 'Sign-in required'; end if;
 perform private.expire_appointments(now(),private.profile_id());
end $$;
revoke all on function public.refresh_appointment_expiry() from public,anon;
grant execute on function public.refresh_appointment_expiry() to authenticated;

create or replace function public.register_walk_in(p_chamber_id uuid,p_request_id uuid,p_name text,p_phone text,p_age int default null,p_gender text default null,p_slot int default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.chambers; d public.profiles; a public.appointments; today date=(now() at time zone 'Asia/Dhaka')::date; slot int; serial int; sch public.schedules;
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
 select * into a from public.appointments where doctor_id=c.doctor_id and request_id=p_request_id;
 if a.id is not null then return to_jsonb(a); end if;
 select * into sch from public.schedules where chamber_id=c.id and lower(day_of_week) in (extract(dow from today)::int::text,lower(to_char(today,'Dy')),lower(trim(to_char(today,'Day')))) limit 1;
 if sch.id is null then raise exception 'No chamber session is scheduled today'; end if;
 if (now() at time zone 'Asia/Dhaka') < today+sch.start_time::time or (now() at time zone 'Asia/Dhaka') >= today+sch.end_time::time then raise exception 'Walk-ins are accepted only during scheduled chamber hours'; end if;
 if p_slot is not null and (p_slot<1 or p_slot>c.daily_booking_limit) then raise exception 'Choose a slot within the chamber capacity'; end if;
 select * into a from public.appointments where hospital_id=c.id and appointment_date=today and is_reserved and patient_id='RESERVED' and status='waiting' and (p_slot is null or booking_slot_number=p_slot) order by booking_slot_number limit 1 for update;
 if a.id is not null then
  update public.appointments set patient_id='walk-in-'||gen_random_uuid()::text,patient_name=p_name,patient_phone=p_phone,patient_age=p_age,patient_gender=p_gender,is_reserved=false,request_id=p_request_id,arrival_time=now() where id=a.id returning * into a;
  return to_jsonb(a);
 end if;
 if p_slot is not null then
  slot=p_slot;
  if exists(select 1 from public.appointments where hospital_id=c.id and appointment_date=today and booking_slot_number=slot and status not in ('cancelled','expired','no_show')) then raise exception 'That slot is already occupied. Choose another slot'; end if;
 else
  select n into slot from generate_series(1,c.daily_booking_limit) n where not exists(select 1 from public.appointments where hospital_id=c.id and appointment_date=today and booking_slot_number=n and status not in ('cancelled','expired','no_show')) order by n limit 1;
 end if;
 if slot is null then raise exception 'This chamber has reached its daily capacity'; end if;
 select coalesce(max(serial_number),0)+1 into serial from public.appointments where hospital_id=c.id and appointment_date=today;
 select * into d from public.profiles where id=c.doctor_id;
 insert into public.appointments(patient_id,patient_name,patient_phone,patient_age,patient_gender,doctor_id,doctor_name,hospital_id,hospital_name,chamber_name,chamber_location,fee,appointment_date,appointment_time,status,serial_number,booking_slot_number,request_id,arrival_time,is_reserved,is_visible_to_patient)
 values('walk-in-'||gen_random_uuid()::text,p_name,p_phone,p_age,p_gender,d.id,d.full_name,c.id,c.hospital_name,c.hospital_name,c.address,c.consultation_fee,today,'Walk-in','waiting',serial,slot,p_request_id,now(),false,true) returning * into a;
 return to_jsonb(a);
end $$;

create or replace function public.queue_snapshot(p_appointment_id uuid) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare a public.appointments; result jsonb;
begin
 perform public.refresh_appointment_expiry();
 select * into a from public.appointments where id=p_appointment_id;
 if a.id is null or not (private.owns_appointment(a.id) or private.can_manage_doctor(a.doctor_id)) then raise exception 'Queue unavailable'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'doctorId',q.doctor_id,'hospitalId',q.hospital_id,'date',q.appointment_date,'time',q.appointment_time,'status',q.status,'serialNumber',coalesce(q.booking_slot_number,q.serial_number),'bookingSlotNumber',q.booking_slot_number,'patientId',case when q.id=a.id then q.patient_id else '' end,'patientName',case when q.id=a.id then q.patient_name else 'Patient' end,'isVisibleToPatient',q.is_visible_to_patient,'consultationStartTime',extract(epoch from q.consultation_start_time)*1000)), '[]'::jsonb) into result
 from public.appointments q where q.doctor_id=a.doctor_id and q.hospital_id=a.hospital_id and q.appointment_date=a.appointment_date;
 return result;
end $$;

create or replace function private.appointment_notification() returns trigger language plpgsql security definer set search_path='' as $$
declare title_text text; event_type text;
begin
 if tg_op='INSERT' then title_text='Appointment confirmed'; event_type='appointment_booked';
 elsif new.status=old.status then return new;
 else title_text='Appointment '||new.status; event_type='appointment_'||new.status; end if;
 if coalesce(current_setting('dococlock.rescheduling',true),'')<>'on' then
 if new.booking_owner_id is not null then
  insert into public.notifications(recipient_id,title,body,type,link,metadata) values(new.booking_owner_id,title_text,'Queue number #'||coalesce(new.booking_slot_number,new.serial_number)||' · '||new.appointment_date||' · '||new.hospital_name,event_type,'/patient/appointments',jsonb_build_object('appointment_id',new.id));
 end if;
 insert into public.notifications(recipient_id,title,body,type,link,metadata) values(new.doctor_id,title_text,'Queue number #'||coalesce(new.booking_slot_number,new.serial_number)||' · '||new.appointment_date,event_type,'/doctor/appointments',jsonb_build_object('appointment_id',new.id));
 end if;
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data) values('appointments',new.id::text,event_type,coalesce(private.profile_id()::text,'system'),jsonb_build_object('status',new.status,'serial',new.serial_number));
 return new;
end $$;

create or replace function public.reschedule_appointment(p_id uuid,p_date date,p_request_id uuid,p_preferred_serial int default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.appointments; result jsonb; previous_flag text;
begin
 select * into a from public.appointments where id=p_id for update;
 if a.id is null or not private.owns_appointment(a.id) then raise exception 'Appointment unavailable'; end if;
 select to_jsonb(b) into result from public.appointments b where b.booking_owner_id=private.profile_id() and b.request_id=p_request_id;
 if result is not null then return result; end if;
 if a.status not in ('waiting','late') then raise exception 'Only waiting appointments can be rescheduled'; end if;
 if a.appointment_date=p_date and (p_preferred_serial is null or p_preferred_serial=a.booking_slot_number) then raise exception 'Choose a different date or slot'; end if;
 previous_flag=current_setting('dococlock.rescheduling',true);
 perform set_config('dococlock.rescheduling','on',true);
 update public.appointments set status='cancelled',cancelled_by='rescheduled' where id=a.id;
 result=public.book_appointment(a.hospital_id,p_date,p_request_id,a.family_member_name,a.chief_complaint,a.visit_type,p_preferred_serial);
 -- If booking fails, the entire transaction rolls back, including the cancellation and notifications.
 perform set_config('dococlock.rescheduling',coalesce(previous_flag,''),true);
 insert into public.notifications(recipient_id,title,body,type,link,metadata)
 select recipient,'Appointment rescheduled',a.appointment_date||' → '||p_date||' · New queue number #'||coalesce(result->>'booking_slot_number',result->>'serial_number'),'appointment_rescheduled',case when recipient=a.doctor_id then '/doctor/appointments' else '/patient/appointments' end,jsonb_build_object('appointment_id',result->>'id','previous_appointment_id',a.id)
 from (select a.booking_owner_id as recipient union select a.doctor_id) r where recipient is not null;
 return result;
end $$;

create or replace function public.save_prescription(p_rx jsonb) returns void language plpgsql security definer set search_path='' as $$
declare a public.appointments; m jsonb; rxid text;
begin
 select * into a from public.appointments where id=(p_rx->>'appointmentId')::uuid for update;
 if a.id is null or a.doctor_id is distinct from private.profile_id() then raise exception 'Not authorized to prescribe for this appointment'; end if;
 if a.status not in ('consulting','completed') then raise exception 'Start the consultation before issuing a prescription'; end if;
 rxid=p_rx->>'id';
 if length(rxid) not between 4 and 100 or jsonb_typeof(p_rx->'medicines')<>'array' or jsonb_array_length(p_rx->'medicines')>100 then raise exception 'Invalid prescription'; end if;
 if exists(select 1 from public.prescriptions where id=rxid and appointment_id=a.id) then return; end if;
 insert into public.prescriptions(id,appointment_id,doctor_id,patient_id,hospital_id,date,diagnosis,clinical_findings,tests_recommended,follow_up_date,notes)
 values(rxid,a.id,a.doctor_id,a.patient_id,a.hospital_id,(now() at time zone 'Asia/Dhaka')::date,p_rx->>'diagnosis',p_rx->>'clinicalFindings',p_rx->>'testsRecommended',nullif(p_rx->>'followUpDate','')::date,p_rx->>'notes');
 for m in select value from jsonb_array_elements(p_rx->'medicines') loop
  if nullif(trim(m->>'name'),'') is null or (m->>'durationDays')::int not between 1 and 3650 or m->>'beforeAfterMeal' not in ('before','after') then raise exception 'Invalid prescription medicine'; end if;
  insert into public.prescription_medicines(prescription_id,name,dosage,duration_days,before_after_meal,start_date) values(rxid,m->>'name',m->>'dosage',(m->>'durationDays')::int,m->>'beforeAfterMeal',(m->>'startDate')::date);
 end loop;
 update public.appointments set has_prescription=true,prescription_id=rxid,status=case when coalesce((p_rx->>'completeAppointment')::boolean,false) then 'completed' else status end where id=a.id;
end $$;

-- Supabase supports pg_cron. Test runtimes without extensions use the same function directly.
do $schedule$
begin
 if exists(select 1 from pg_available_extensions where name='pg_cron') then
  create extension if not exists pg_cron;
  execute $job$select cron.schedule('dococlock-expire-appointments','* * * * *','select private.expire_appointments()')$job$;
 else
  raise notice 'pg_cron unavailable: deploy an external one-minute scheduler for private.expire_appointments';
 end if;
end $schedule$;
select private.expire_appointments();
notify pgrst,'reload schema';
commit;
