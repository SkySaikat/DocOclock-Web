begin;
-- Reject elapsed online appointment times; staff walk-ins use their own authorized transaction.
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


drop function if exists public.reschedule_appointment(uuid,date,uuid);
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
 select recipient,'Appointment rescheduled',a.appointment_date||' → '||p_date||' · New serial #'||(result->>'serial_number'),'appointment_rescheduled',case when recipient=a.doctor_id then '/doctor/appointments' else '/patient/appointments' end,jsonb_build_object('appointment_id',result->>'id','previous_appointment_id',a.id)
 from (select a.booking_owner_id as recipient union select a.doctor_id) r where recipient is not null;
 return result;
end $$;


revoke all on function public.reschedule_appointment(uuid,date,uuid,int) from public,anon;
grant execute on function public.reschedule_appointment(uuid,date,uuid,int) to authenticated;

create or replace function public.register_walk_in(p_chamber_id uuid,p_request_id uuid,p_name text,p_phone text,p_age int default null,p_gender text default null,p_slot int default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.chambers; d public.profiles; a public.appointments; today date=(now() at time zone 'Asia/Dhaka')::date; slot int; serial int;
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
revoke all on function public.register_walk_in(uuid,uuid,text,text,int,text,int) from public,anon;
grant execute on function public.register_walk_in(uuid,uuid,text,text,int,text,int) to authenticated;

-- Classify historical reschedules only where the dedicated event explicitly links the old booking.
update public.appointments a set cancelled_by='rescheduled' where a.status='cancelled' and exists(select 1 from public.notifications n where n.type='appointment_rescheduled' and n.metadata->>'previous_appointment_id'=a.id::text);
notify pgrst,'reload schema';
commit;
