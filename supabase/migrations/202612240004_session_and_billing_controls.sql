begin;
create table public.closed_chamber_sessions (
 chamber_id uuid not null references public.chambers(id),session_date date not null,
 reason text not null,closed_by uuid not null references public.profiles(id),closed_at timestamptz not null default now(),primary key(chamber_id,session_date)
);
alter table public.closed_chamber_sessions enable row level security;
grant select(chamber_id,session_date,reason) on public.closed_chamber_sessions to anon,authenticated;
create policy closed_sessions_visible on public.closed_chamber_sessions for select using(true);
-- The public reason contains only operational information, never patient details.
create or replace function private.guard_closed_session() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(new.doctor_id::text||new.appointment_date::text,0));
 if exists(select 1 from public.closed_chamber_sessions where chamber_id=new.hospital_id and session_date=new.appointment_date) then raise exception 'This session has ended. Choose another date'; end if;
 return new;
end $$;
revoke all on function private.guard_closed_session() from public,anon,authenticated;
create trigger closed_session_guard before insert on public.appointments for each row execute function private.guard_closed_session();
create or replace function public.cancel_chamber_session(p_chamber uuid,p_date date,p_reason text) returns void language plpgsql security definer set search_path='' as $$
declare c public.chambers;
begin
 select * into c from public.chambers where id=p_chamber;
 if c.id is null or not private.can_manage_doctor(c.doctor_id,'manage_queue') then raise exception 'Queue permission required'; end if;
 if p_date<>(now() at time zone 'Asia/Dhaka')::date then raise exception 'Only today’s session can be ended here'; end if;
 if length(trim(coalesce(p_reason,'')))<3 then raise exception 'Give a reason for ending this session'; end if;
 perform pg_advisory_xact_lock(hashtextextended(c.doctor_id::text||p_date::text,0));
 if exists(select 1 from public.appointments where hospital_id=c.id and appointment_date=p_date and status='consulting') then raise exception 'Complete the current consultation before ending the session'; end if;
 insert into public.closed_chamber_sessions(chamber_id,session_date,reason,closed_by) values(c.id,p_date,'Session ended by chamber',private.profile_id()) on conflict do nothing;
 if not found then return; end if;
 update public.appointments set status='cancelled',cancelled_by='doctor' where hospital_id=c.id and appointment_date=p_date and status in ('waiting','late');
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data) values('chambers',c.id::text,'session_cancelled',private.profile_id()::text,jsonb_build_object('date',p_date,'reason',left(p_reason,500)));
end $$;
create or replace function public.serial_wallet() returns jsonb language plpgsql security definer set search_path='' as $$
declare a private.booking_accounts; s private.serial_pricing_settings;
begin
 if not exists(select 1 from public.profiles where id=private.profile_id() and role='PATIENT') then raise exception 'Patient sign-in required'; end if;
 select * into s from private.serial_pricing_settings where id;
 if s.enabled and exists(select 1 from auth.users where id=auth.uid() and phone_confirmed_at is not null) then a=private.ensure_booking_account(); else select * into a from private.booking_accounts where profile_id=private.profile_id(); end if;
 return jsonb_build_object('enabled',s.enabled,'verified',a.profile_id is not null,'freeRemaining',case when a.profile_id is null then null when now()<a.free_expires_at then greatest(0,s.free_limit-a.free_used) else 0 end,'creditBalance',coalesce(a.credit_balance,0),'freeExpiresAt',a.free_expires_at);
end $$;
revoke all on function public.serial_wallet() from public,anon;
grant execute on function public.serial_wallet() to authenticated;
-- Staff may label a phone request; it remains free and never earns an assistant share.
create or replace function public.register_phone_booking(p_chamber_id uuid,p_request_id uuid,p_name text,p_phone text,p_age int default null,p_gender text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare a jsonb;
begin
 a=public.register_walk_in(p_chamber_id,p_request_id,p_name,p_phone,p_age,p_gender,null);
 update public.appointments set booking_source='phone',arrival_time=null where id=(a->>'id')::uuid and booking_owner_id is null;
 select to_jsonb(b) into a from public.appointments b where b.id=(a->>'id')::uuid;
 return a;
end $$;
revoke all on function public.register_phone_booking(uuid,uuid,text,text,int,text) from public,anon;
grant execute on function public.register_phone_booking(uuid,uuid,text,text,int,text) to authenticated;
create table public.booking_review_flags (
 appointment_id uuid primary key references public.appointments(id),reason text not null,
 created_at timestamptz not null default now(),reviewed_at timestamptz
);
alter table public.booking_review_flags enable row level security;
grant select on public.booking_review_flags to authenticated;
create policy booking_flags_admin on public.booking_review_flags for select to authenticated using(private.is_admin());
create or replace function private.flag_booking_pattern() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.booking_source='online' and new.family_member_name is null and new.patient_age is not null and exists(select 1 from public.appointments a where a.doctor_id=new.doctor_id and a.booking_owner_id<>new.booking_owner_id and lower(trim(a.patient_name))=lower(trim(new.patient_name)) and a.patient_age=new.patient_age and a.created_at>now()-interval '6 months') then
  insert into public.booking_review_flags(appointment_id,reason) values(new.id,'Same name, age and doctor across different profiles; review identity, do not automatically reject') on conflict do nothing;
 end if;
 return new;
end $$;
revoke all on function private.flag_booking_pattern() from public,anon,authenticated;
create trigger booking_pattern_review after insert on public.appointments for each row execute function private.flag_booking_pattern();
notify pgrst,'reload schema';
commit;
