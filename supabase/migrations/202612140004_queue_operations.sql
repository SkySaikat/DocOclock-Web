begin;
create or replace function public.reschedule_appointment(p_id uuid,p_date date,p_request_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.appointments; result jsonb;
begin
 select * into a from public.appointments where id=p_id for update;
 if a.id is null or not private.owns_appointment(a.id) then raise exception 'Appointment unavailable'; end if;
 if a.status not in ('waiting','late') then raise exception 'Only waiting appointments can be rescheduled'; end if;
 if a.appointment_date=p_date then raise exception 'Choose a different date'; end if;
 update public.appointments set status='cancelled',cancelled_by='patient' where id=a.id;
 result=public.book_appointment(a.hospital_id,p_date,p_request_id,a.family_member_name,a.chief_complaint,a.visit_type,null);
 -- If booking fails, the entire transaction rolls back, including the cancellation and notifications.
 return result;
end $$;
revoke all on function public.reschedule_appointment(uuid,date,uuid) from public,anon;
grant execute on function public.reschedule_appointment(uuid,date,uuid) to authenticated;

create or replace function public.set_appointment_payment(p_id uuid,p_paid boolean) returns void language plpgsql security definer set search_path='' as $$
declare a public.appointments;
begin
 select * into a from public.appointments where id=p_id for update;
 if a.id is null or not private.can_manage_doctor(a.doctor_id,'manage_appointments') then raise exception 'Not authorized'; end if;
 if a.status in ('cancelled','expired','no_show') then raise exception 'Payment cannot be recorded for this appointment'; end if;
 update public.appointments set payment_status=case when p_paid then 'paid' else 'unpaid' end where id=a.id;
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data) values('appointments',a.id::text,'payment_recorded',private.profile_id()::text,jsonb_build_object('paid',p_paid));
end $$;
revoke all on function public.set_appointment_payment(uuid,boolean) from public,anon;
grant execute on function public.set_appointment_payment(uuid,boolean) to authenticated;

create or replace function private.queue_delay_notification() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and (new.meta_status,new.delay_minutes) is not distinct from (old.meta_status,old.delay_minutes) then return new; end if;
 insert into public.notifications(recipient_id,title,body,type,link,metadata)
 select distinct a.booking_owner_id,case when new.meta_status='BREAK' then 'Consultations paused for a break' when new.meta_status='DELAYED' then 'Doctor arrival delayed' else 'Queue status updated' end,
 case when new.meta_status in ('BREAK','DELAYED') then 'Reported delay: '||coalesce(new.delay_minutes,0)||' minutes. Open Track Serial for the latest estimate.' else 'Open Track Serial for the latest estimate.' end,
 'queue_status','/live-serial',jsonb_build_object('doctor_id',new.doctor_id)
 from public.appointments a where a.doctor_id=new.doctor_id and a.hospital_id=new.hospital_id and a.appointment_date=new.session_date and a.status in ('waiting','late','consulting') and a.booking_owner_id is not null;
 return new;
end $$;
revoke all on function private.queue_delay_notification() from public,anon,authenticated;
create trigger queue_delay_notification after insert or update on public.queue_sessions for each row execute function private.queue_delay_notification();
create or replace function public.transition_appointment(p_id uuid,p_status text) returns void language plpgsql security definer set search_path='' as $$
declare a public.appointments;
begin
 select * into a from public.appointments where id=p_id;
 if a.id is null or not private.can_manage_doctor(a.doctor_id) then raise exception 'Not authorized'; end if;
 perform pg_advisory_xact_lock(hashtextextended(a.doctor_id::text||a.appointment_date::text,0));
 if p_status='consulting' then
  update public.appointments set status='completed' where doctor_id=a.doctor_id and appointment_date=a.appointment_date and status='consulting' and id<>p_id;
 end if;
 update public.appointments set status=p_status where id=p_id;
end $$;
revoke all on function public.transition_appointment(uuid,text) from public,anon;
grant execute on function public.transition_appointment(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
