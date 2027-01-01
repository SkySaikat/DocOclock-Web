begin;
-- Queue fairness enforcement (slice A):
-- 1. A consultation may only be started for the head of the queue. Starting
--    anyone else must first go through prioritize_appointment (reason +
--    audit row + notify affected patients). Enforced in the appointment
--    guard trigger, so direct table updates cannot bypass the RPC either.
-- 2. Late patients are deprioritised: "late" = status 'late' (staff marked
--    the patient as not arrived / missed their turn). Service order is
--    on-time waiting first, then late; stable queue_position, then serial,
--    within each group. A late patient who arrives returns to 'waiting'.
-- 3. Reserved-slot assignment persists via assign_reserved_slot; the patient
--    joins the queue tail and the held capacity place is consumed.
-- 4. Walk-in capacity respects the schedule cap (least of chamber daily
--    limit and schedule max_patients, as online booking) and duplicate
--    active walk-ins (same phone + patient name, same doctor/chamber/day)
--    are rejected. Idempotent request retries still return the original.

-- Head-of-queue guard, added to the existing appointment guard.
create or replace function private.guard_appointment() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.payment_status not in ('paid','unpaid') or new.status not in ('waiting','late','consulting','completed','cancelled','expired','no_show') then raise exception 'Invalid appointment state'; end if;
 if new.status in ('consulting','completed','no_show') and new.serial_fee_status='pending' then raise exception 'Payment must be confirmed before consultation'; end if;
 if tg_op='UPDATE' then
  if new.status='completed' and old.status<>'completed' and not coalesce(new.has_prescription,false) and not new.no_prescription then raise exception 'Save a prescription or explicitly confirm no prescription'; end if;
  if old.is_reserved and old.patient_id='RESERVED' and not new.is_reserved and private.can_manage_doctor(old.doctor_id,'manage_appointments') then
   -- A clinician may attach a walk-in to an unassigned reserved slot, once.
   old.patient_id=new.patient_id;
  end if;
  if (new.doctor_id,new.hospital_id,new.appointment_date,new.serial_number,new.patient_id,new.booking_owner_id,new.fee) is distinct from (old.doctor_id,old.hospital_id,old.appointment_date,old.serial_number,old.patient_id,old.booking_owner_id,old.fee) then raise exception 'Booking identity is immutable; cancel and rebook'; end if;
  if old.status<>new.status and not (
    (old.status in ('waiting','late') and new.status in ('waiting','late','consulting','cancelled','expired','no_show')) or
    (old.status='consulting' and new.status in ('completed','expired'))
  ) then raise exception 'Invalid appointment transition'; end if;
  if new.status='consulting' and old.status<>'consulting' then
   if coalesce(new.is_reserved,false) then raise exception 'Assign a patient to this reserved slot before starting a consultation'; end if;
   -- Only the head patient may start directly. Anyone ranked ahead in
   -- service order (on-time waiting before late, then queue position, then
   -- serial) blocks the start; use prioritize_appointment with a reason.
   if exists(
    select 1 from public.appointments q
    where q.hospital_id=new.hospital_id and q.appointment_date=new.appointment_date
      and q.id<>new.id and q.status in ('waiting','late')
      and not coalesce(q.is_reserved,false) and q.serial_fee_status<>'pending'
      and (case when q.status='late' then 1 else 0 end,
           coalesce(q.queue_position,q.serial_number), q.serial_number)
        < (case when old.status='late' then 1 else 0 end,
           coalesce(new.queue_position,new.serial_number), new.serial_number)
   ) then raise exception 'This patient is not at the head of the queue. Give explicit priority with a recorded reason first, or consult the next patient'; end if;
   new.consultation_start_time=now();
  end if;
  if new.status='completed' and old.status<>'completed' then new.completed_at=now(); new.consultation_end_time=now(); end if;
  if new.status='cancelled' and old.status<>'cancelled' then
   new.cancelled_at=now();
   if coalesce(current_setting('dococlock.rescheduling',true),'')<>'on' then new.cancelled_by=case when private.owns_appointment(new.id) then 'patient' else 'doctor' end; end if;
  end if;
 end if;
 return new;
end $$;

-- Transition RPC: same head rule with a clear message (guard also enforces),
-- and a late patient marked arrived rejoins the on-time queue.
create or replace function public.transition_appointment(p_id uuid,p_status text) returns void language plpgsql security definer set search_path='' as $$
declare a public.appointments;
begin
 select * into a from public.appointments where id=p_id;
 if a.id is null or not private.can_manage_doctor(a.doctor_id) then raise exception 'Queue permission required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(a.doctor_id::text||a.appointment_date::text,0));
 select * into a from public.appointments where id=p_id for update;
 if p_status='consulting' and exists(select 1 from public.appointments where doctor_id=a.doctor_id and appointment_date=a.appointment_date and status='consulting' and id<>p_id) then raise exception 'Complete the current consultation first'; end if;
 if p_status='completed' and not a.has_prescription and not a.no_prescription then raise exception 'Save a prescription or let the doctor explicitly confirm no prescription'; end if;
 update public.appointments
    set status=p_status,
        arrival_time=case when p_status='waiting' and a.status='late' then now() else arrival_time end
  where id=p_id;
end $$;
revoke all on function public.transition_appointment(uuid,text) from public,anon;
grant execute on function public.transition_appointment(uuid,text) to authenticated;

-- Explicit priority remains the only queue-jump path (reason, audit, notify
-- affected patients). Reserved placeholders and payment holds cannot jump.
create or replace function public.prioritize_appointment(p_id uuid,p_before uuid,p_reason text) returns void language plpgsql security definer set search_path='' as $$
declare a public.appointments; b public.appointments; previous numeric; pos numeric;
begin
 select * into a from public.appointments where id=p_id;
 if a.id is null or not private.can_manage_doctor(a.doctor_id) then raise exception 'Queue permission required'; end if;
 if length(trim(coalesce(p_reason,'')))<3 then raise exception 'Give a reason for priority'; end if;
 perform pg_advisory_xact_lock(hashtextextended(a.doctor_id::text||a.appointment_date::text,0));
 select * into a from public.appointments where id=p_id for update;
 select * into b from public.appointments where id=p_before and hospital_id=a.hospital_id and appointment_date=a.appointment_date and status in ('waiting','late') and not coalesce(is_reserved,false) and serial_fee_status<>'pending' for update;
 if b.id is null or a.status not in ('waiting','late') or coalesce(a.is_reserved,false) or a.serial_fee_status='pending' or a.id=b.id then raise exception 'Choose two waiting patients in the same session'; end if;
 if coalesce(a.queue_position,a.serial_number)<coalesce(b.queue_position,b.serial_number) then raise exception 'Patient is already before the selected position'; end if;
 select coalesce(max(queue_position),coalesce(b.queue_position,b.serial_number)-2) into previous from public.appointments where hospital_id=a.hospital_id and appointment_date=a.appointment_date and coalesce(queue_position,serial_number)<coalesce(b.queue_position,b.serial_number) and status in ('waiting','late','consulting');
 pos=(previous+coalesce(b.queue_position,b.serial_number))/2;
 insert into public.notifications(recipient_id,title,body,type,link,metadata)
 select distinct booking_owner_id,'Queue priority changed','The chamber prioritized a patient. Open Track Serial for your updated ahead-count and estimated time.','queue_priority','/live-serial',jsonb_build_object('appointment_id',a.id)
 from public.appointments where hospital_id=a.hospital_id and appointment_date=a.appointment_date and status in ('waiting','late') and coalesce(queue_position,serial_number)>=coalesce(b.queue_position,b.serial_number) and coalesce(queue_position,serial_number)<coalesce(a.queue_position,a.serial_number) and booking_owner_id is not null;
 -- Priority for a late patient also marks them arrived, or the head rule would still block them.
 update public.appointments set queue_position=pos,status='waiting',
   arrival_time=case when status='late' then now() else arrival_time end where id=a.id;
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data) values('appointments',a.id::text,'explicit_queue_priority',private.profile_id()::text,jsonb_build_object('before',b.id,'reason',left(trim(p_reason),500)));
end $$;
revoke all on function public.prioritize_appointment(uuid,uuid,text) from public,anon;
grant execute on function public.prioritize_appointment(uuid,uuid,text) to authenticated;

-- Walk-in registration: schedule capacity cap + duplicate check.
create or replace function public.register_walk_in(p_chamber_id uuid,p_request_id uuid,p_name text,p_phone text,p_age int default null,p_gender text default null,p_slot int default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.chambers; d public.profiles; a public.appointments; today date=(now() at time zone 'Asia/Dhaka')::date; slot int; serial int; sch public.schedules; cap int;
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
 -- Capacity is the schedule cap, exactly as online booking computes it.
 cap=least(c.daily_booking_limit,sch.max_patients);
 if p_slot is not null and (p_slot<1 or p_slot>cap) then raise exception 'Choose a slot within the chamber capacity'; end if;
 -- Duplicate check: same patient (phone + name) already active with this
 -- doctor at this chamber today. A family member with a different name on
 -- the same phone is a different patient and remains allowed.
 if exists(
  select 1 from public.appointments q
  where q.doctor_id=c.doctor_id and q.hospital_id=c.id and q.appointment_date=today
    and q.status in ('waiting','late','consulting') and not coalesce(q.is_reserved,false)
    and right(regexp_replace(coalesce(q.patient_phone,''),'[^0-9]','','g'),11)=right(regexp_replace(p_phone,'[^0-9]','','g'),11)
    and lower(trim(coalesce(q.family_member_name,q.patient_name,'')))=lower(p_name)
 ) then raise exception 'This patient already has an active booking with this doctor at this chamber today'; end if;
 -- Reserved capacity is not queue priority. Retire any unused legacy placeholders,
 -- retaining their historical serial, then allocate a new immutable serial at the tail.
 update public.appointments set status='cancelled',cancelled_by='doctor' where hospital_id=c.id and appointment_date=today and is_reserved and patient_id='RESERVED' and status in ('waiting','late') and (p_slot is null or booking_slot_number=p_slot);
 if (select count(*) from public.appointments where hospital_id=c.id and appointment_date=today and status in ('waiting','late','consulting') and not coalesce(is_reserved,false) and serial_fee_status<>'pending')>=cap then
  raise exception 'This chamber has reached its daily capacity';
 end if;
 if p_slot is not null then
  slot=p_slot;
  if exists(select 1 from public.appointments where hospital_id=c.id and appointment_date=today and booking_slot_number=slot and status not in ('cancelled','expired','no_show')) then raise exception 'That slot is already occupied. Choose another slot'; end if;
 else
  select n into slot from generate_series(1,cap) n where not exists(select 1 from public.appointments where hospital_id=c.id and appointment_date=today and booking_slot_number=n and status not in ('cancelled','expired','no_show')) order by n limit 1;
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

-- Assign a walk-in to an open reserved slot, persistently and audited. The
-- patient joins the queue tail (reserved capacity is not queue priority) and
-- one held capacity place is consumed.
create or replace function public.assign_reserved_slot(p_id uuid,p_name text,p_phone text) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.appointments;
begin
 select * into a from public.appointments where id=p_id;
 if a.id is null or not private.can_manage_doctor(a.doctor_id,'manage_appointments') then raise exception 'Queue permission required'; end if;
 p_name=trim(p_name); p_phone=regexp_replace(trim(p_phone),'[ ()-]','','g');
 if p_name is null or length(p_name)<2 or length(p_name)>120 then raise exception 'Enter a patient name between 2 and 120 characters'; end if;
 if p_phone is null or p_phone !~ '^(\+?880|0)1[3-9][0-9]{8}$' then raise exception 'Enter a valid Bangladesh mobile number'; end if;
 perform pg_advisory_xact_lock(hashtextextended(a.doctor_id::text||a.appointment_date::text,0));
 select * into a from public.appointments where id=p_id for update;
 if not coalesce(a.is_reserved,false) or a.patient_id<>'RESERVED' or a.status not in ('waiting','late') then
  raise exception 'This reserved slot is no longer open. Refresh the queue and retry';
 end if;
 if exists(
  select 1 from public.appointments q
  where q.doctor_id=a.doctor_id and q.hospital_id=a.hospital_id and q.appointment_date=a.appointment_date
    and q.id<>a.id and q.status in ('waiting','late','consulting') and not coalesce(q.is_reserved,false)
    and right(regexp_replace(coalesce(q.patient_phone,''),'[^0-9]','','g'),11)=right(regexp_replace(p_phone,'[^0-9]','','g'),11)
    and lower(trim(coalesce(q.family_member_name,q.patient_name,'')))=lower(p_name)
 ) then raise exception 'This patient already has an active booking with this doctor at this chamber today'; end if;
 update public.appointments set
   patient_id='walk-in-'||gen_random_uuid()::text,
   patient_name=p_name, patient_phone=p_phone,
   is_reserved=false, is_visible_to_patient=true,
   booking_source='walk_in', status='waiting', arrival_time=now(),
   queue_position=(select coalesce(max(queue_position),0)+1 from public.appointments where hospital_id=a.hospital_id and appointment_date=a.appointment_date)
 where id=a.id returning * into a;
 update public.queue_sessions set reserved_slots_count=greatest(0,coalesce(reserved_slots_count,0)-1)
  where doctor_id=a.doctor_id and hospital_id=a.hospital_id and session_date=a.appointment_date;
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data)
  values('appointments',a.id::text,'reserved_slot_assigned',private.profile_id()::text,jsonb_build_object('serial',a.serial_number));
 return to_jsonb(a);
end $$;
revoke all on function public.assign_reserved_slot(uuid,text,text) from public,anon;
grant execute on function public.assign_reserved_slot(uuid,text,text) to authenticated;

notify pgrst,'reload schema';
commit;
