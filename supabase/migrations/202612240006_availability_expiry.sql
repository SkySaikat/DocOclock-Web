begin;
create or replace function private.allocate_booking(p_chamber_id uuid,p_date date,p_request_id uuid,p_family_name text default null,p_complaint text default null,p_visit_type text default null,p_preferred_serial int default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.profiles; c public.chambers; d public.profiles; sch public.schedules; a public.appointments; reserved int; cap int; serial int; slot int; duration int; slot_time text;
begin
 select * into p from public.profiles where id=private.profile_id() and role='PATIENT';
 if p.id is null then raise exception 'Patient sign-in required'; end if;
 if p_date<(now() at time zone 'Asia/Dhaka')::date or p_date>(now() at time zone 'Asia/Dhaka')::date+365 or p_request_id is null then raise exception 'Select a valid appointment date'; end if;
 -- One lock per doctor/day also serializes duplicates across different chambers.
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
create or replace function public.booking_availability(p_chamber_id uuid,p_date date) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('closed',exists(select 1 from public.closed_chamber_sessions where chamber_id=p_chamber_id and session_date=p_date),'takenSerials',coalesce(jsonb_agg(booking_slot_number),'[]'::jsonb),'count',count(*))
 from public.appointments where hospital_id=p_chamber_id and appointment_date=p_date and status not in ('cancelled','expired','no_show') and (status in ('consulting','completed') or (expires_at>now() and (serial_fee_status<>'pending' or checkout_expires_at>now())))
$$;
notify pgrst,'reload schema';
commit;
