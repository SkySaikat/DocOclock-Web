begin;
-- Production registration + pricing controls (2027-01-01).
-- Hospital self-registration: public submits a request; only a super admin can
-- approve/reject. Approval creates the hospital row; the hospital-admin account
-- is then provisioned through the existing server-only hospital-account
-- function (never by matching an existing email). No privileged access is
-- granted by submitting this form.
create table if not exists public.hospital_registration_requests (
  id uuid primary key default gen_random_uuid(),
  hospital_name text not null check (length(trim(hospital_name)) between 2 and 160),
  address text not null check (length(trim(address)) between 5 and 300),
  district text check (district is null or length(trim(district)) between 2 and 80),
  contact_name text not null check (length(trim(contact_name)) between 2 and 120),
  contact_email text not null check (contact_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' and length(contact_email) <= 254),
  contact_phone text not null check (contact_phone ~ '^01[3-9][0-9]{8}$'),
  trade_licence_ref text check (trade_licence_ref is null or length(trim(trade_licence_ref)) between 3 and 120),
  message text check (message is null or length(message) <= 1000),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  review_note text,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  hospital_id uuid references public.hospitals(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One live request per contact email; a rejected applicant may re-apply.
create unique index if not exists hospital_registration_pending_email
  on public.hospital_registration_requests (lower(contact_email)) where status = 'pending';
create index if not exists hospital_registration_status_created
  on public.hospital_registration_requests (status, created_at desc);
alter table public.hospital_registration_requests enable row level security;
revoke all on public.hospital_registration_requests from public, anon, authenticated;
grant select on public.hospital_registration_requests to authenticated;
drop policy if exists hospital_registration_admin_read on public.hospital_registration_requests;
create policy hospital_registration_admin_read on public.hospital_registration_requests
  for select to authenticated using (private.is_admin());

create or replace function public.submit_hospital_registration(
  p_hospital_name text, p_address text, p_district text,
  p_contact_name text, p_contact_email text, p_contact_phone text,
  p_trade_licence_ref text default null, p_message text default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare request_id uuid; phone text;
begin
  phone := regexp_replace(coalesce(p_contact_phone,''), '[^0-9]', '', 'g');
  if phone ~ '^8801[3-9][0-9]{8}$' then phone := substring(phone from 3); end if;
  if phone !~ '^01[3-9][0-9]{8}$' then raise exception 'Enter a valid Bangladesh mobile number'; end if;
  if length(trim(coalesce(p_hospital_name,''))) not between 2 and 160 then raise exception 'Hospital name is required'; end if;
  if length(trim(coalesce(p_address,''))) not between 5 and 300 then raise exception 'Hospital address is required'; end if;
  if length(trim(coalesce(p_contact_name,''))) not between 2 and 120 then raise exception 'Contact person name is required'; end if;
  if coalesce(p_contact_email,'') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(p_contact_email) > 254 then
    raise exception 'Enter a valid contact email';
  end if;
  if exists (select 1 from public.profiles where lower(email) = lower(trim(p_contact_email))) then
    raise exception 'This email already has a DocOclock account. Sign in or contact support instead of registering again.';
  end if;
  insert into public.hospital_registration_requests
    (hospital_name, address, district, contact_name, contact_email, contact_phone, trade_licence_ref, message)
  values (trim(p_hospital_name), trim(p_address), nullif(trim(coalesce(p_district,'')),''),
          trim(p_contact_name), lower(trim(p_contact_email)), phone,
          nullif(trim(coalesce(p_trade_licence_ref,'')),''), nullif(trim(coalesce(p_message,'')),''))
  returning id into request_id;
  return request_id;
exception when unique_violation then
  raise exception 'A registration request for this email is already pending review.';
end $$;
revoke all on function public.submit_hospital_registration(text,text,text,text,text,text,text,text) from public;
grant execute on function public.submit_hospital_registration(text,text,text,text,text,text,text,text) to anon, authenticated;

create or replace function public.review_hospital_registration(
  p_request uuid, p_approve boolean, p_note text default ''
) returns uuid language plpgsql security definer set search_path='' as $$
declare r public.hospital_registration_requests; new_hospital uuid;
begin
  if not private.is_admin() then raise exception 'Super admin permission required'; end if;
  select * into r from public.hospital_registration_requests where id = p_request for update;
  if r.id is null then raise exception 'Registration request unavailable'; end if;
  if r.status <> 'pending' then raise exception 'This request was already reviewed'; end if;
  if not p_approve and length(trim(coalesce(p_note,''))) < 3 then
    raise exception 'Enter a rejection reason so the applicant can correct it';
  end if;
  if p_approve then
    -- contact_info is publicly readable; the applicant's private contact stays on the request.
    insert into public.hospitals (name, address)
    values (r.hospital_name, r.address)
    returning id into new_hospital;
  end if;
  update public.hospital_registration_requests
     set status = case when p_approve then 'approved' else 'rejected' end,
         review_note = nullif(trim(coalesce(p_note,'')),''),
         reviewed_by = private.profile_id(), reviewed_at = now(),
         hospital_id = new_hospital, updated_at = now()
   where id = r.id;
  insert into public.audit_logs (table_name, record_id, action, changed_by, new_data)
  values ('hospital_registration_requests', r.id::text, 'hospital_registration_reviewed',
          private.profile_id()::text,
          jsonb_build_object('approved', p_approve, 'hospital_id', new_hospital));
  return new_hospital;
end $$;
revoke all on function public.review_hospital_registration(uuid,boolean,text) from public, anon;
grant execute on function public.review_hospital_registration(uuid,boolean,text) to authenticated;

-- Super-admin pricing controls over the existing private settings row.
-- Fee/free-limit stay locked to the approved model (৳20, first 5 free) by the
-- table checks; this RPC controls enablement gates and records an audit entry.
create or replace function public.get_serial_pricing_settings()
returns jsonb language plpgsql security definer set search_path='' as $$
declare s private.serial_pricing_settings;
begin
  if not private.is_admin() then raise exception 'Super admin permission required'; end if;
  select * into s from private.serial_pricing_settings where id;
  return jsonb_build_object('enabled', s.enabled, 'merchantReady', s.merchant_ready,
    'policiesApproved', s.policies_approved, 'fee', s.fee, 'freeLimit', s.free_limit,
    'freeMonths', s.free_months, 'promoCap', s.promo_cap,
    'supportPhone', s.support_phone, 'businessName', s.business_name);
end $$;
create or replace function public.update_serial_pricing_settings(
  p_enabled boolean, p_merchant_ready boolean, p_policies_approved boolean,
  p_free_months integer, p_promo_cap integer, p_support_phone text, p_business_name text
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not private.is_admin() then raise exception 'Super admin permission required'; end if;
  if p_free_months not between 1 and 24 then raise exception 'Free-booking validity must be 1–24 months'; end if;
  if p_promo_cap not between 0 and 100000 then raise exception 'Promo cap out of range'; end if;
  if p_enabled and not (p_merchant_ready and p_policies_approved
      and length(trim(coalesce(p_support_phone,''))) > 5
      and length(trim(coalesce(p_business_name,''))) > 1) then
    raise exception 'Charging cannot be enabled until merchant setup, approved policies, support phone and business name are all recorded';
  end if;
  update private.serial_pricing_settings
     set enabled = p_enabled, merchant_ready = p_merchant_ready,
         policies_approved = p_policies_approved, free_months = p_free_months,
         promo_cap = p_promo_cap, support_phone = nullif(trim(coalesce(p_support_phone,'')),''),
         business_name = nullif(trim(coalesce(p_business_name,'')),'')
   where id;
  insert into public.audit_logs (table_name, record_id, action, changed_by, new_data)
  values ('serial_pricing_settings', 'singleton', 'pricing_settings_updated',
          private.profile_id()::text,
          jsonb_build_object('enabled', p_enabled, 'merchant_ready', p_merchant_ready,
                             'policies_approved', p_policies_approved));
  return public.get_serial_pricing_settings();
end $$;
revoke all on function public.get_serial_pricing_settings(),
  public.update_serial_pricing_settings(boolean,boolean,boolean,integer,integer,text,text) from public, anon;
grant execute on function public.get_serial_pricing_settings(),
  public.update_serial_pricing_settings(boolean,boolean,boolean,integer,integer,text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
