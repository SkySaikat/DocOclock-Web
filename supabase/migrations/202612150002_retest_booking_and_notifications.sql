begin;
-- Preserve historical serials, but release cancelled capacity independently.
alter table public.appointments add column if not exists booking_slot_number integer;
update public.appointments set booking_slot_number=serial_number where booking_slot_number is null;
create unique index if not exists appointments_occupied_booking_slot on public.appointments(hospital_id,appointment_date,booking_slot_number) where status not in ('cancelled','expired','no_show');
create or replace function private.guard_appointment() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.payment_status not in ('paid','unpaid') or new.status not in ('waiting','late','consulting','completed','cancelled','expired','no_show') then raise exception 'Invalid appointment state'; end if;
 if tg_op='INSERT' then new.booking_slot_number=coalesce(new.booking_slot_number,new.serial_number); end if;
 if tg_op='UPDATE' then
  if (new.booking_slot_number,new.appointment_time) is distinct from (old.booking_slot_number,old.appointment_time) then raise exception 'Booking identity is immutable; cancel and rebook'; end if;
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
  if slot<=reserved or slot>cap or exists(select 1 from public.appointments where hospital_id=c.id and appointment_date=p_date and booking_slot_number=slot and status not in ('cancelled','expired','no_show')) then raise exception 'That time slot is no longer available'; end if;
 else
  select n into slot from generate_series(reserved+1,cap) n where not exists(select 1 from public.appointments where hospital_id=c.id and appointment_date=p_date and booking_slot_number=n and status not in ('cancelled','expired','no_show')) order by n limit 1;
  if slot is null then raise exception 'Booking limit reached'; end if;
 end if;
 slot_time=case when c.consultation_duration_minutes>0 then to_char(sch.start_time::time+(slot-1)*duration*interval '1 minute','HH24:MI') else sch.start_time||' - '||sch.end_time end;
 insert into public.appointments(patient_id,booking_owner_id,family_member_name,patient_name,patient_phone,patient_age,patient_gender,doctor_id,doctor_name,hospital_id,hospital_name,chamber_name,chamber_location,fee,appointment_date,appointment_time,status,serial_number,booking_slot_number,request_id,chief_complaint,visit_type)
 values(p.id::text,p.id,p_family_name,coalesce(p_family_name,p.full_name),coalesce(p.phone,''),p.age,p.gender,d.id,d.full_name,c.id,c.hospital_name,c.hospital_name,c.address,c.consultation_fee,p_date,slot_time,'waiting',serial,slot,p_request_id,left(p_complaint,2000),p_visit_type) returning * into a;
 return to_jsonb(a);
end $$;

create or replace function public.queue_snapshot(p_appointment_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a public.appointments; result jsonb;
begin
 select * into a from public.appointments where id=p_appointment_id;
 if a.id is null or not (private.owns_appointment(a.id) or private.can_manage_doctor(a.doctor_id)) then raise exception 'Queue unavailable'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'doctorId',q.doctor_id,'hospitalId',q.hospital_id,'date',q.appointment_date,'time',q.appointment_time,'status',q.status,'serialNumber',q.serial_number,'bookingSlotNumber',q.booking_slot_number,'patientId',case when q.id=a.id then q.patient_id else '' end,'patientName',case when q.id=a.id then q.patient_name else 'Patient' end,'isVisibleToPatient',q.is_visible_to_patient,'consultationStartTime',extract(epoch from q.consultation_start_time)*1000)), '[]'::jsonb) into result
 from public.appointments q where q.doctor_id=a.doctor_id and q.hospital_id=a.hospital_id and q.appointment_date=a.appointment_date;
 return result;
end $$;

create or replace function public.booking_availability(p_chamber_id uuid,p_date date) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('takenSerials',coalesce(jsonb_agg(booking_slot_number),'[]'::jsonb),'count',count(*)) from public.appointments where hospital_id=p_chamber_id and appointment_date=p_date and status not in ('cancelled','expired','no_show')
$$;


create or replace function private.appointment_notification() returns trigger language plpgsql security definer set search_path='' as $$
declare title_text text; event_type text;
begin
 if tg_op='INSERT' then title_text='Appointment confirmed'; event_type='appointment_booked';
 elsif new.status=old.status then return new;
 else title_text='Appointment '||new.status; event_type='appointment_'||new.status; end if;
 if coalesce(current_setting('dococlock.rescheduling',true),'')<>'on' then
 if new.booking_owner_id is not null then
  insert into public.notifications(recipient_id,title,body,type,link,metadata) values(new.booking_owner_id,title_text,'Serial #'||new.serial_number||' · '||new.appointment_date||' · '||new.hospital_name,event_type,'/patient/appointments',jsonb_build_object('appointment_id',new.id));
 end if;
 insert into public.notifications(recipient_id,title,body,type,link,metadata) values(new.doctor_id,title_text,'Serial #'||new.serial_number||' · '||new.appointment_date,event_type,'/doctor/appointments',jsonb_build_object('appointment_id',new.id));
 end if;
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data) values('appointments',new.id::text,event_type,coalesce(private.profile_id()::text,'system'),jsonb_build_object('status',new.status,'serial',new.serial_number));
 return new;
end $$;

create or replace function public.reschedule_appointment(p_id uuid,p_date date,p_request_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.appointments; result jsonb; previous_flag text;
begin
 select * into a from public.appointments where id=p_id for update;
 if a.id is null or not private.owns_appointment(a.id) then raise exception 'Appointment unavailable'; end if;
 select to_jsonb(b) into result from public.appointments b where b.booking_owner_id=private.profile_id() and b.request_id=p_request_id;
 if result is not null then return result; end if;
 if a.status not in ('waiting','late') then raise exception 'Only waiting appointments can be rescheduled'; end if;
 if a.appointment_date=p_date then raise exception 'Choose a different date'; end if;
 previous_flag=current_setting('dococlock.rescheduling',true);
 perform set_config('dococlock.rescheduling','on',true);
 update public.appointments set status='cancelled',cancelled_by='patient' where id=a.id;
 result=public.book_appointment(a.hospital_id,p_date,p_request_id,a.family_member_name,a.chief_complaint,a.visit_type,null);
 -- If booking fails, the entire transaction rolls back, including the cancellation and notifications.
 perform set_config('dococlock.rescheduling',coalesce(previous_flag,''),true);
 insert into public.notifications(recipient_id,title,body,type,link,metadata)
 select recipient,'Appointment rescheduled',a.appointment_date||' → '||p_date||' · New serial #'||(result->>'serial_number'),'appointment_rescheduled',case when recipient=a.doctor_id then '/doctor/appointments' else '/patient/appointments' end,jsonb_build_object('appointment_id',result->>'id','previous_appointment_id',a.id)
 from (select a.booking_owner_id as recipient union select a.doctor_id) r where recipient is not null;
 return result;
end $$;

-- Browser subscriptions still obey the recipient's RLS policy.
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='notifications') then
  alter publication supabase_realtime add table public.notifications;
 end if;
end $$;
notify pgrst,'reload schema';
commit;
