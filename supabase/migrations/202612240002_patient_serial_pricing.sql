begin;
-- Draft defaults. This migration NEVER enables charging. Only an operator can enable it
-- after merchant, policy, support, phone verification and acceptance requirements are met.
create table private.serial_pricing_settings (
 id boolean primary key default true check(id), enabled boolean not null default false,
 merchant_ready boolean not null default false, policies_approved boolean not null default false,
 fee integer not null default 20 check(fee=20), free_limit integer not null default 5 check(free_limit=5),
 free_months integer not null default 6 check(free_months>0), promo_cap integer not null default 200 check(promo_cap>=0),
 support_phone text, business_name text,
 check(not enabled or (merchant_ready and policies_approved and coalesce(length(support_phone),0)>5 and coalesce(length(business_name),0)>1))
);
insert into private.serial_pricing_settings(id) values(true);
create table private.booking_accounts (
 mobile text primary key, profile_id uuid not null unique references public.profiles(id),
 free_used integer not null default 0 check(free_used>=0), free_expires_at timestamptz not null,
 credit_balance integer not null default 0 check(credit_balance>=0)
);
create table public.serial_fee_ledger (
 id uuid primary key default gen_random_uuid(),patient_id uuid not null references public.profiles(id),
 appointment_id uuid not null references public.appointments(id),event text not null,
 amount integer not null default 0,free_delta integer not null default 0,created_at timestamptz not null default now(),
 unique(appointment_id,event)
);
create table public.assistant_earnings (
 appointment_id uuid primary key references public.appointments(id),doctor_id uuid not null references public.profiles(id),
 chamber_id uuid not null references public.chambers(id),assistant_id uuid not null references public.profiles(id),
 amount integer not null default 10 check(amount=10),funding text not null check(funding in ('patient_fee','promotion')),
 completed_at timestamptz not null default now(),payout_reference text,paid_at timestamptz
);
alter table public.serial_fee_ledger enable row level security;
alter table public.assistant_earnings enable row level security;
grant select on public.serial_fee_ledger,public.assistant_earnings to authenticated;
create policy fee_receipts_self on public.serial_fee_ledger for select to authenticated using(patient_id=private.profile_id() or private.is_admin());
create policy earnings_participants on public.assistant_earnings for select to authenticated using(assistant_id=private.profile_id() or doctor_id=private.profile_id() or private.is_admin());
create table private.gateway_receipts (provider_id text primary key,appointment_id uuid not null unique references public.appointments(id),amount integer not null check(amount=20),currency text not null check(currency='BDT'),created_at timestamptz default now());
alter table public.chambers add column if not exists report_serial_fee_exempt boolean not null default false;
alter table public.chambers add column if not exists earning_assistant_id uuid references public.profiles(id);
alter table public.appointments add column if not exists serial_fee_status text not null default 'legacy' check(serial_fee_status in ('legacy','free','exempt','credit','pending','paid','refunded'));
alter table public.appointments add column if not exists serial_fee_amount integer not null default 0;
alter table public.appointments add column if not exists checkout_expires_at timestamptz;

create or replace function private.ensure_booking_account() returns private.booking_accounts language plpgsql security definer set search_path='' as $$
declare p public.profiles; verified_mobile text; account private.booking_accounts; months int;
begin
 select * into p from public.profiles where id=private.profile_id() and role='PATIENT';
 if p.id is null then raise exception 'Patient sign-in required'; end if;
 select u.phone into verified_mobile from auth.users u where u.id=auth.uid() and u.phone_confirmed_at is not null;
 if verified_mobile is null then raise exception 'Verify your mobile number before using online serial fees or free bookings'; end if;
 verified_mobile=regexp_replace(verified_mobile,'[^0-9]','','g');
 if verified_mobile ~ '^01[3-9][0-9]{8}$' then verified_mobile='88'||verified_mobile; end if;
 if verified_mobile !~ '^8801[3-9][0-9]{8}$' then raise exception 'Verify a Bangladesh mobile number'; end if;
 select free_months into months from private.serial_pricing_settings where id;
 insert into private.booking_accounts(mobile,profile_id,free_expires_at) values(verified_mobile,p.id,p.created_at+make_interval(months=>months)) on conflict do nothing;
 select * into account from private.booking_accounts where mobile=verified_mobile and profile_id=p.id;
 if account.profile_id is null then raise exception 'This verified mobile is already linked to another patient profile. Contact support'; end if;
 return account;
end $$;
revoke all on function private.ensure_booking_account() from public,anon,authenticated;

create or replace function public.serial_fee_quote(p_chamber uuid,p_visit_type text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare settings private.serial_pricing_settings; account private.booking_accounts; c public.chambers; remaining int; charge int; method text;
begin
 select * into settings from private.serial_pricing_settings where id;
 select * into c from public.chambers where id=p_chamber and status='active';
 if c.id is null then raise exception 'Chamber unavailable'; end if;
 if not settings.enabled then return jsonb_build_object('enabled',false,'method','legacy','serialFee',0,'dueNow',0,'consultationFee',case when p_visit_type in ('report','report_discussion','follow-up','follow_up') then coalesce(c.fee_report,c.consultation_fee) else c.consultation_fee end,'total',case when p_visit_type in ('report','report_discussion','follow-up','follow_up') then coalesce(c.fee_report,c.consultation_fee) else c.consultation_fee end,'freeRemaining',null,'creditBalance',null); end if;
 account=private.ensure_booking_account();
 remaining=case when now()<account.free_expires_at then greatest(0,settings.free_limit-account.free_used) else 0 end;
 method=case when p_visit_type in ('report','report_discussion','follow-up','follow_up') and c.report_serial_fee_exempt then 'exempt' when remaining>0 then 'free' when account.credit_balance>=settings.fee then 'credit' else 'pending' end;
 charge=case when method in ('free','exempt') then 0 else settings.fee end;
 return jsonb_build_object('enabled',true,'method',method,'serialFee',charge,'dueNow',case when method='pending' then charge else 0 end,'consultationFee',case when p_visit_type in ('report','report_discussion','follow-up','follow_up') then coalesce(c.fee_report,c.consultation_fee) else c.consultation_fee end,'total',case when p_visit_type in ('report','report_discussion','follow-up','follow_up') then coalesce(c.fee_report,c.consultation_fee) else c.consultation_fee end+charge,'freeRemaining',remaining,'freeExpiresAt',account.free_expires_at,'creditBalance',account.credit_balance);
end $$;
revoke all on function public.serial_fee_quote(uuid,text) from public,anon;
grant execute on function public.serial_fee_quote(uuid,text) to authenticated;

create or replace function private.price_online_booking() returns trigger language plpgsql security definer set search_path='' as $$
declare settings private.serial_pricing_settings; account private.booking_accounts; quote jsonb; source public.appointments;
begin
 if new.visit_type in ('report','report_discussion','follow-up','follow_up') then select coalesce(fee_report,consultation_fee) into new.fee from public.chambers where id=new.hospital_id; end if;
 if new.booking_owner_id is null then return new; end if;
 if nullif(current_setting('dococlock.reschedule_source',true),'') is not null then
  select * into source from public.appointments where id=current_setting('dococlock.reschedule_source',true)::uuid and booking_owner_id=private.profile_id() and hospital_id=new.hospital_id and status='cancelled' and cancelled_by='rescheduled';
  if source.id is null then raise exception 'Reschedule source unavailable'; end if;
  new.serial_fee_status=source.serial_fee_status;new.serial_fee_amount=source.serial_fee_amount;
  return new;
 end if;
 select * into settings from private.serial_pricing_settings where id;
 if not settings.enabled then return new; end if;
 if new.booking_owner_id is distinct from private.profile_id() then raise exception 'Online bookings must be patient initiated'; end if;
 account=private.ensure_booking_account();
 perform 1 from private.booking_accounts where profile_id=account.profile_id for update;
 quote=public.serial_fee_quote(new.hospital_id,new.visit_type);
 new.serial_fee_status=quote->>'method';new.serial_fee_amount=(quote->>'serialFee')::int;
 if new.serial_fee_status='free' then update private.booking_accounts set free_used=free_used+1 where profile_id=account.profile_id;
 elsif new.serial_fee_status='credit' then update private.booking_accounts set credit_balance=credit_balance-settings.fee where profile_id=account.profile_id;
 elsif new.serial_fee_status='pending' then new.checkout_expires_at=least(now()+interval '10 minutes',private.appointment_deadline(new.hospital_id,new.appointment_date));
 end if;
 return new;
end $$;
revoke all on function private.price_online_booking() from public,anon,authenticated;
create trigger price_online_booking before insert on public.appointments for each row execute function private.price_online_booking();

create or replace function private.record_serial_fee_event() returns trigger language plpgsql security definer set search_path='' as $$
declare c public.chambers; start_at timestamptz; eligible boolean; cap int; month_start timestamptz;
begin
 if tg_op='INSERT' then
  if nullif(current_setting('dococlock.reschedule_source',true),'') is not null then
   insert into public.serial_fee_ledger(patient_id,appointment_id,event) values(new.booking_owner_id,new.id,'rescheduled');
   return new;
  end if;
  if new.serial_fee_status in ('free','credit','pending','exempt') then insert into public.serial_fee_ledger(patient_id,appointment_id,event,amount,free_delta) values(new.booking_owner_id,new.id,new.serial_fee_status,case when new.serial_fee_status='credit' then -20 else 0 end,case when new.serial_fee_status='free' then 1 else 0 end); end if;
  return new;
 end if;
 if new.status=old.status then return new; end if;
 if new.status in ('cancelled','expired') and coalesce(new.cancelled_by,'')<>'rescheduled' and old.serial_fee_status in ('paid','credit','free') then
  select (new.appointment_date+s.start_time::time) at time zone 'Asia/Dhaka' into start_at from public.schedules s where s.chamber_id=new.hospital_id and lower(s.day_of_week) in (extract(dow from new.appointment_date)::int::text,lower(to_char(new.appointment_date,'Dy')),lower(trim(to_char(new.appointment_date,'Day')))) order by s.start_time limit 1;
  eligible=new.status='expired' or new.cancelled_by='doctor' or now()<=start_at-interval '2 hours';
  if eligible then
   insert into public.serial_fee_ledger(patient_id,appointment_id,event,amount,free_delta) values(new.booking_owner_id,new.id,'restored',case when old.serial_fee_status='free' then 0 else 20 end,case when old.serial_fee_status='free' then -1 else 0 end) on conflict do nothing;
   if found then update private.booking_accounts set credit_balance=credit_balance+case when old.serial_fee_status='free' then 0 else 20 end,free_used=greatest(0,free_used-case when old.serial_fee_status='free' then 1 else 0 end) where profile_id=new.booking_owner_id; end if;
  end if;
 end if;
 if new.status='completed' and new.booking_source='online' and new.serial_fee_status in ('paid','credit','free') then
  select * into c from public.chambers where id=new.hospital_id;
  if c.earning_assistant_id is null or not exists(select 1 from public.profiles where id=c.earning_assistant_id and parent_id=new.doctor_id and role='ASSISTANT' and registration_status='approved') then return new; end if;
  month_start=date_trunc('month',now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka';
  perform pg_advisory_xact_lock(hashtextextended(c.id::text||month_start::text,2));
  select promo_cap into cap from private.serial_pricing_settings where id;
  if new.serial_fee_status='free' and (select count(*) from public.assistant_earnings where chamber_id=c.id and funding='promotion' and completed_at>=month_start)>=cap then return new; end if;
  insert into public.assistant_earnings(appointment_id,doctor_id,chamber_id,assistant_id,funding) values(new.id,new.doctor_id,c.id,c.earning_assistant_id,case when new.serial_fee_status='free' then 'promotion' else 'patient_fee' end) on conflict do nothing;
 end if;
 return new;
end $$;
revoke all on function private.record_serial_fee_event() from public,anon,authenticated;
create trigger serial_fee_events after insert or update on public.appointments for each row execute function private.record_serial_fee_event();

-- Only a server which has validated the gateway transaction may settle a fee.
create or replace function public.settle_serial_fee(p_appointment uuid,p_provider_id text,p_amount integer,p_currency text) returns void language plpgsql security definer set search_path='' as $$
declare a public.appointments;
begin
 select * into a from public.appointments where id=p_appointment;
 if a.id is not null then perform pg_advisory_xact_lock(hashtextextended(a.doctor_id::text||a.appointment_date::text,0)); end if;
 select * into a from public.appointments where id=p_appointment for update;
 if a.id is null or p_amount<>20 or p_currency<>'BDT' or length(coalesce(p_provider_id,''))<4 then raise exception 'Payment details do not match the booking'; end if;
 if exists(select 1 from private.gateway_receipts where appointment_id=a.id and provider_id=p_provider_id) then return; end if;
 if a.serial_fee_status<>'pending' then raise exception 'Booking is not awaiting payment'; end if;
 insert into private.gateway_receipts(provider_id,appointment_id,amount,currency) values(p_provider_id,a.id,p_amount,p_currency);
 if a.status in ('cancelled','expired') or a.checkout_expires_at<=now() then
  insert into public.serial_fee_ledger(patient_id,appointment_id,event,amount) values(a.booking_owner_id,a.id,'late_payment_credit',20);
  update private.booking_accounts set credit_balance=credit_balance+20 where profile_id=a.booking_owner_id;
  update public.appointments set serial_fee_status='refunded',status=case when status='waiting' then 'expired' else status end where id=a.id;
 else
  perform pg_advisory_xact_lock(hashtextextended(a.doctor_id::text||a.appointment_date::text,0));
  update public.appointments set serial_fee_status='paid',queue_position=(select coalesce(max(queue_position),0)+1 from public.appointments where hospital_id=a.hospital_id and appointment_date=a.appointment_date) where id=a.id;
  insert into public.serial_fee_ledger(patient_id,appointment_id,event,amount) values(a.booking_owner_id,a.id,'gateway_paid',20);
  insert into public.notifications(recipient_id,title,body,type,link,metadata) values(a.booking_owner_id,'Serial confirmed','Serial #'||a.serial_number||' · Online serial fee ৳20 paid. Consultation fee remains payable at the chamber.','payment_confirmed','/patient/appointments',jsonb_build_object('appointment_id',a.id));
 end if;
end $$;
revoke all on function public.settle_serial_fee(uuid,text,integer,text) from public,anon,authenticated;
grant execute on function public.settle_serial_fee(uuid,text,integer,text) to service_role;

create or replace function private.expire_appointments(p_now timestamptz default now(),p_profile uuid default null) returns void language plpgsql security definer set search_path='' as $$
begin
 update public.appointments a set status='expired' where a.status in ('waiting','late')
 and (a.expires_at<=p_now or (a.serial_fee_status='pending' and a.checkout_expires_at<=p_now))
 and (p_profile is null or a.patient_id=p_profile::text or a.booking_owner_id=p_profile or private.can_manage_doctor(a.doctor_id));
end $$;

create or replace function public.cancel_chamber_session(p_chamber uuid,p_date date,p_reason text) returns void language plpgsql security definer set search_path='' as $$
declare c public.chambers;
begin
 select * into c from public.chambers where id=p_chamber;
 if c.id is null or not private.can_manage_doctor(c.doctor_id) then raise exception 'Queue permission required'; end if;
 if length(trim(coalesce(p_reason,'')))<3 then raise exception 'Give a reason for ending this session'; end if;
 perform pg_advisory_xact_lock(hashtextextended(c.doctor_id::text||p_date::text,0));
 update public.appointments set status='cancelled',cancelled_by='doctor' where hospital_id=c.id and appointment_date=p_date and status in ('waiting','late');
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data) values('chambers',c.id::text,'session_cancelled',private.profile_id()::text,jsonb_build_object('date',p_date,'reason',left(p_reason,500)));
end $$;
revoke all on function public.cancel_chamber_session(uuid,date,text) from public,anon;
grant execute on function public.cancel_chamber_session(uuid,date,text) to authenticated;

-- Ledger is read-only to clients. Actual payouts remain an operator's external financial action.
create or replace function public.record_assistant_payout(p_ids uuid[],p_reference text) returns void language plpgsql security definer set search_path='' as $$
begin
 if length(trim(coalesce(p_reference,'')))<4 then raise exception 'Verified payout reference required'; end if;
 if coalesce(cardinality(p_ids),0)=0 or exists(select 1 from unnest(p_ids) n where n is null or not exists(select 1 from public.assistant_earnings e where e.appointment_id=n)) then raise exception 'Select valid earned bookings'; end if;
 if (select count(distinct assistant_id) from public.assistant_earnings where appointment_id=any(p_ids))<>1 then raise exception 'Record one assistant transfer at a time'; end if;
 if exists(select 1 from public.assistant_earnings where appointment_id=any(p_ids) and paid_at is not null and payout_reference<>p_reference) then raise exception 'A different payout has already been recorded'; end if;
 update public.assistant_earnings set payout_reference=p_reference,paid_at=now() where appointment_id=any(p_ids) and paid_at is null;
end $$;
revoke all on function public.record_assistant_payout(uuid[],text) from public,anon,authenticated;
grant execute on function public.record_assistant_payout(uuid[],text) to service_role;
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
  if new.status='consulting' and old.status<>'consulting' then new.consultation_start_time=now(); end if;
  if new.status='completed' and old.status<>'completed' then new.completed_at=now(); new.consultation_end_time=now(); end if;
  if new.status='cancelled' and old.status<>'cancelled' then
   new.cancelled_at=now();
   if coalesce(current_setting('dococlock.rescheduling',true),'')<>'on' then new.cancelled_by=case when private.owns_appointment(new.id) then 'patient' else 'doctor' end; end if;
  end if;
 end if;
 return new;
end $$;
create or replace function public.queue_snapshot(p_appointment_id uuid) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare a public.appointments; result jsonb;
begin
 perform public.refresh_appointment_expiry();
 select * into a from public.appointments where id=p_appointment_id;
 if a.id is null or not (private.owns_appointment(a.id) or private.can_manage_doctor(a.doctor_id)) then raise exception 'Queue unavailable'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'doctorId',q.doctor_id,'hospitalId',q.hospital_id,'date',q.appointment_date,'time',q.appointment_time,'status',q.status,'serialNumber',q.serial_number,'queuePosition',q.queue_position,'isReserved',q.is_reserved,'bookingSlotNumber',q.booking_slot_number,'patientId',case when q.id=a.id then q.patient_id else '' end,'patientName',case when q.id=a.id then q.patient_name else 'Patient' end,'isVisibleToPatient',q.is_visible_to_patient,'consultationStartTime',extract(epoch from q.consultation_start_time)*1000)), '[]'::jsonb) into result
 from public.appointments q where q.doctor_id=a.doctor_id and q.hospital_id=a.hospital_id and q.appointment_date=a.appointment_date and q.serial_fee_status<>'pending';
 return result;
end $$;
create or replace function private.appointment_notification() returns trigger language plpgsql security definer set search_path='' as $$
declare title_text text; event_type text;
begin
 if tg_op='INSERT' and new.serial_fee_status='pending' then return new; end if;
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
notify pgrst,'reload schema';
commit;
