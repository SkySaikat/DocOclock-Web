begin;
-- A serial identifies a historical record. Queue position and capacity slots are separate.
alter table public.appointments add column if not exists queue_position numeric;
alter table public.appointments add column if not exists booking_source text not null default 'online';
alter table public.appointments add column if not exists no_prescription boolean not null default false;
update public.appointments set queue_position=serial_number,
 booking_source=case when patient_id like 'walk-in-%' or booking_owner_id is null then 'walk_in' else 'online' end
 where queue_position is null;
create or replace function private.enqueue_appointment() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(new.doctor_id::text||new.appointment_date::text,0));
 select coalesce(max(queue_position),0)+1 into new.queue_position from public.appointments where hospital_id=new.hospital_id and appointment_date=new.appointment_date;
 new.booking_source=case when new.booking_owner_id is not null then 'online' else 'walk_in' end;
 return new;
end $$;
revoke all on function private.enqueue_appointment() from public,anon,authenticated;
create trigger enqueue_appointment before insert on public.appointments for each row execute function private.enqueue_appointment();
-- Staff must use the validated RPCs; table writes cannot bypass allocation or pricing.
revoke insert,update on public.appointments from authenticated;
grant update(status,arrival_time,is_visible_to_patient) on public.appointments to authenticated;
-- An assistant with booking permissions does not gain doctor-only chamber settings.
drop policy chamber_owner on public.chambers;
create policy chamber_owner on public.chambers for all to authenticated using(doctor_id=private.profile_id() or private.is_admin()) with check(doctor_id=private.profile_id() or private.is_admin());
drop policy schedule_owner on public.schedules;
create policy schedule_owner on public.schedules for all to authenticated using(exists(select 1 from public.chambers c where c.id=chamber_id and (c.doctor_id=private.profile_id() or private.is_admin()))) with check(exists(select 1 from public.chambers c where c.id=chamber_id and (c.doctor_id=private.profile_id() or private.is_admin())));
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
 -- Reserved capacity is not queue priority. Retire any unused legacy placeholders,
 -- retaining their historical serial, then allocate a new immutable serial at the tail.
 update public.appointments set status='cancelled',cancelled_by='doctor' where hospital_id=c.id and appointment_date=today and is_reserved and patient_id='RESERVED' and status in ('waiting','late') and (p_slot is null or booking_slot_number=p_slot);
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
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'doctorId',q.doctor_id,'hospitalId',q.hospital_id,'date',q.appointment_date,'time',q.appointment_time,'status',q.status,'serialNumber',q.serial_number,'queuePosition',q.queue_position,'bookingSlotNumber',q.booking_slot_number,'patientId',case when q.id=a.id then q.patient_id else '' end,'patientName',case when q.id=a.id then q.patient_name else 'Patient' end,'isVisibleToPatient',q.is_visible_to_patient,'consultationStartTime',extract(epoch from q.consultation_start_time)*1000)), '[]'::jsonb) into result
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
  insert into public.notifications(recipient_id,title,body,type,link,metadata) values(new.booking_owner_id,title_text,'Queue number #'||new.serial_number||' · '||new.appointment_date||' · '||new.hospital_name,event_type,'/patient/appointments',jsonb_build_object('appointment_id',new.id));
 end if;
 insert into public.notifications(recipient_id,title,body,type,link,metadata) values(new.doctor_id,title_text,'Queue number #'||new.serial_number||' · '||new.appointment_date,event_type,'/doctor/appointments',jsonb_build_object('appointment_id',new.id));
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
 select recipient,'Appointment rescheduled',a.appointment_date||' → '||p_date||' · New queue number #'||(result->>'serial_number'),'appointment_rescheduled',case when recipient=a.doctor_id then '/doctor/appointments' else '/patient/appointments' end,jsonb_build_object('appointment_id',result->>'id','previous_appointment_id',a.id)
 from (select a.booking_owner_id as recipient union select a.doctor_id) r where recipient is not null;
 return result;
end $$;
alter table public.prescriptions add column if not exists patient_name text,add column if not exists patient_age integer,add column if not exists patient_gender text;
update public.prescriptions r set patient_name=a.patient_name,patient_age=a.patient_age,patient_gender=a.patient_gender from public.appointments a where a.id=r.appointment_id;
create or replace function public.save_prescription(p_rx jsonb) returns void language plpgsql security definer set search_path='' as $$
declare a public.appointments; m jsonb; rxid text;
begin
 select * into a from public.appointments where id=(p_rx->>'appointmentId')::uuid for update;
 if a.id is null or a.doctor_id is distinct from private.profile_id() then raise exception 'Not authorized to prescribe for this appointment'; end if;
 if a.status not in ('consulting','completed') then raise exception 'Start the consultation before issuing a prescription'; end if;
 if jsonb_typeof(p_rx->'medicines') is distinct from 'array' then raise exception 'Medicine list must be an array'; end if;
 if nullif(trim(p_rx->>'diagnosis'),'') is null and coalesce(jsonb_array_length(p_rx->'medicines'),0)=0 then raise exception 'Enter a diagnosis or medicine, or explicitly complete this visit without a prescription'; end if;
 if p_rx ? 'patientAge' and nullif(p_rx->>'patientAge','') is not null and (p_rx->>'patientAge')::int not between 0 and 130 then raise exception 'Patient age must be between 0 and 130'; end if;
 if nullif(p_rx->>'patientGender','') is not null and p_rx->>'patientGender' not in ('Male','Female','Other') then raise exception 'Choose a valid patient sex'; end if;
 rxid=p_rx->>'id';
 if length(rxid) not between 4 and 100 or jsonb_typeof(p_rx->'medicines')<>'array' or jsonb_array_length(p_rx->'medicines')>100 then raise exception 'Invalid prescription'; end if;
 if exists(select 1 from public.prescriptions where id=rxid and appointment_id=a.id) then return; end if;
 insert into public.prescriptions(id,appointment_id,doctor_id,patient_id,hospital_id,date,diagnosis,clinical_findings,tests_recommended,follow_up_date,notes,patient_name,patient_age,patient_gender)
 values(rxid,a.id,a.doctor_id,a.patient_id,a.hospital_id,(now() at time zone 'Asia/Dhaka')::date,p_rx->>'diagnosis',p_rx->>'clinicalFindings',p_rx->>'testsRecommended',nullif(p_rx->>'followUpDate','')::date,p_rx->>'notes',coalesce(nullif(trim(p_rx->>'patientName'),''),a.patient_name),case when p_rx ? 'patientAge' then nullif(p_rx->>'patientAge','')::int else a.patient_age end,case when p_rx ? 'patientGender' then nullif(p_rx->>'patientGender','') else a.patient_gender end);
 for m in select value from jsonb_array_elements(p_rx->'medicines') loop
  if nullif(trim(m->>'name'),'') is null or (m->>'durationDays')::int not between 1 and 3650 or m->>'beforeAfterMeal' not in ('before','after') then raise exception 'Invalid prescription medicine'; end if;
  insert into public.prescription_medicines(prescription_id,name,dosage,duration_days,before_after_meal,start_date) values(rxid,m->>'name',m->>'dosage',(m->>'durationDays')::int,m->>'beforeAfterMeal',(m->>'startDate')::date);
 end loop;
 update public.appointments set has_prescription=true,no_prescription=false,prescription_id=rxid,status=case when coalesce((p_rx->>'completeAppointment')::boolean,false) then 'completed' else status end where id=a.id;
end $$;

create or replace function public.complete_without_prescription(p_id uuid,p_confirm boolean) returns void language plpgsql security definer set search_path='' as $$
declare a public.appointments;
begin
 select * into a from public.appointments where id=p_id for update;
 if a.id is null or a.doctor_id is distinct from private.profile_id() then raise exception 'Only the doctor may confirm no prescription'; end if;
 if p_confirm is distinct from true then raise exception 'Confirm no prescription for this visit'; end if;
 if a.status='completed' and a.no_prescription then return; end if;
 if a.status<>'consulting' or a.has_prescription then raise exception 'This visit cannot be completed without a prescription'; end if;
 update public.appointments set no_prescription=true,status='completed' where id=a.id;
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data) values('appointments',a.id::text,'completed_without_prescription',private.profile_id()::text,jsonb_build_object('confirmed',true));
end $$;
revoke all on function public.complete_without_prescription(uuid,boolean) from public,anon;
grant execute on function public.complete_without_prescription(uuid,boolean) to authenticated;

create or replace function public.prioritize_appointment(p_id uuid,p_before uuid,p_reason text) returns void language plpgsql security definer set search_path='' as $$
declare a public.appointments; b public.appointments; previous numeric; pos numeric;
begin
 select * into a from public.appointments where id=p_id;
 if a.id is null or not private.can_manage_doctor(a.doctor_id) then raise exception 'Queue permission required'; end if;
 if length(trim(coalesce(p_reason,'')))<3 then raise exception 'Give a reason for priority'; end if;
 perform pg_advisory_xact_lock(hashtextextended(a.doctor_id::text||a.appointment_date::text,0));
 select * into a from public.appointments where id=p_id for update;
 select * into b from public.appointments where id=p_before and hospital_id=a.hospital_id and appointment_date=a.appointment_date and status in ('waiting','late') for update;
 if b.id is null or a.status not in ('waiting','late') or a.id=b.id then raise exception 'Choose two waiting patients in the same session'; end if;
 if a.queue_position<b.queue_position then raise exception 'Patient is already before the selected position'; end if;
 select coalesce(max(queue_position),b.queue_position-2) into previous from public.appointments where hospital_id=a.hospital_id and appointment_date=a.appointment_date and queue_position<b.queue_position and status in ('waiting','late','consulting');
 pos=(previous+b.queue_position)/2;
 insert into public.notifications(recipient_id,title,body,type,link,metadata)
 select distinct booking_owner_id,'Queue priority changed','The chamber prioritized a patient. Open Track Serial for your updated ahead-count and estimated time.','queue_priority','/live-serial',jsonb_build_object('appointment_id',a.id)
 from public.appointments where hospital_id=a.hospital_id and appointment_date=a.appointment_date and status in ('waiting','late') and queue_position>=b.queue_position and queue_position<a.queue_position and booking_owner_id is not null;
 update public.appointments set queue_position=pos where id=a.id;
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data) values('appointments',a.id::text,'explicit_queue_priority',private.profile_id()::text,jsonb_build_object('before',b.id,'reason',left(trim(p_reason),500)));
end $$;
revoke all on function public.prioritize_appointment(uuid,uuid,text) from public,anon;
grant execute on function public.prioritize_appointment(uuid,uuid,text) to authenticated;

create or replace function public.transition_appointment(p_id uuid,p_status text) returns void language plpgsql security definer set search_path='' as $$
declare a public.appointments;
begin
 select * into a from public.appointments where id=p_id;
 if a.id is null or not private.can_manage_doctor(a.doctor_id) then raise exception 'Queue permission required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(a.doctor_id::text||a.appointment_date::text,0));
 if p_status='consulting' and exists(select 1 from public.appointments where doctor_id=a.doctor_id and appointment_date=a.appointment_date and status='consulting' and id<>p_id) then raise exception 'Complete the current consultation first'; end if;
 if p_status='completed' and not a.has_prescription and not a.no_prescription then raise exception 'Save a prescription or let the doctor explicitly confirm no prescription'; end if;
 update public.appointments set status=p_status where id=p_id;
end $$;
-- Exact review counts accompany aggregate ratings; no synthetic rating counts.
create or replace view public.public_doctors with (security_barrier=true) as
 select id,full_name,role,registration_status,specialty,degrees,bmdc_number,image_url,experience_years,total_patients,
 coalesce((select round(avg(r.rating)::numeric,1) from public.doctor_reviews r where r.doctor_id=p.id),0) as rating,
 about,city,(select count(*) from public.doctor_reviews r where r.doctor_id=p.id) as review_count
 from public.profiles p where role='DOCTOR' and registration_status='approved' and not p.is_demo;
notify pgrst,'reload schema';
commit;
