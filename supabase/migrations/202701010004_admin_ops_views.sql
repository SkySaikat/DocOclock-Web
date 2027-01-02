begin;
-- Admin operations completeness (2027-01-01, slice C).
-- Hospital-admin ops (profile, appointments/queues, patients, billing,
-- chamber schedules, branch/sector edit+delete, prescription metadata) and
-- super-admin completeness (audit log, branch roster, appointments/revenue,
-- doctor-count reconciliation) plus real public platform counts.
--
-- Why security-definer RPCs instead of security-invoker views: the base
-- tables deliberately deny these roles (appointments are doctor/patient
-- scoped, prescriptions doctor/patient only, chambers doctor-only), so an
-- invoker view would return nothing. Each function below re-checks the
-- caller explicitly (private.owns_hospital / private.is_admin) and returns
-- only the columns that role needs. No clinical text (diagnosis, complaint,
-- medicines, notes) is ever returned to an admin role; prescription access
-- is metadata counts only. Every write records an audit_logs entry.

-- ─── Hospital profile ────────────────────────────────────────────────────────
create or replace function public.hospital_profile_update(
  p_hospital uuid, p_name text, p_address text, p_contact_info text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare h public.hospitals;
begin
  if not private.owns_hospital(p_hospital) then raise exception 'Hospital permission required'; end if;
  if length(trim(coalesce(p_name,''))) not between 2 and 160 then raise exception 'Hospital name must be 2–160 characters'; end if;
  if length(trim(coalesce(p_address,''))) not between 5 and 300 then raise exception 'Hospital address must be 5–300 characters'; end if;
  if length(coalesce(p_contact_info,'')) > 300 then raise exception 'Contact info is too long'; end if;
  update public.hospitals
     set name = trim(p_name), address = trim(p_address),
         contact_info = nullif(trim(coalesce(p_contact_info,'')),''),
         updated_at = now()
   where id = p_hospital
   returning * into h;
  insert into public.audit_logs (table_name, record_id, action, changed_by, new_data)
  values ('hospitals', h.id::text, 'hospital_profile_updated', private.profile_id()::text,
          jsonb_build_object('name', h.name));
  return jsonb_build_object('id', h.id, 'name', h.name, 'address', h.address,
                            'contact_info', h.contact_info, 'owner_id', h.owner_id,
                            'created_at', h.created_at, 'updated_at', h.updated_at);
end $$;

-- ─── Hospital appointments / queues (read-only, one day) ────────────────────
-- Patient name/phone are operational (front-desk queue identity) and scoped
-- to chambers linked to this hospital. Chief complaint is clinical and is
-- deliberately not returned.
create or replace function public.hospital_ops_appointments(
  p_hospital uuid, p_date date default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare day date := coalesce(p_date, (now() at time zone 'Asia/Dhaka')::date);
begin
  if not private.owns_hospital(p_hospital) then raise exception 'Hospital permission required'; end if;
  return jsonb_build_object(
    'date', day,
    'chambers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'chamber_id', c.id, 'doctor_id', c.doctor_id,
        'doctor_name', coalesce(p.full_name, 'Unknown doctor'),
        'specialty', p.specialty, 'branch_id', c.branch_id, 'sector_id', c.sector_id,
        'branch_name', b.name, 'sector_name', s.name, 'status', c.status,
        'session_status', q.session_status, 'is_doctor_arrived', coalesce(q.is_doctor_arrived, false),
        'delay_minutes', coalesce(q.delay_minutes, 0),
        'appointments', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', a.id, 'serial_number', a.serial_number, 'status', a.status,
            'patient_name', a.patient_name, 'patient_phone', a.patient_phone,
            'patient_age', a.patient_age, 'patient_gender', a.patient_gender,
            'appointment_time', a.appointment_time, 'fee', a.fee,
            'payment_status', a.payment_status, 'serial_fee_status', a.serial_fee_status,
            'booking_source', a.booking_source, 'category', a.category,
            'has_prescription', a.has_prescription, 'arrival_time', a.arrival_time,
            'created_at', a.created_at
          ) order by a.serial_number)
          from public.appointments a
          where a.hospital_id = c.id and a.appointment_date = day
            and not a.is_reserved and a.serial_fee_status not in ('pending','refunded')
            and coalesce(a.cancelled_by,'') <> 'rescheduled'
        ), '[]'::jsonb)
      ) order by p.full_name, c.created_at)
      from public.chambers c
      left join public.profiles p on p.id = c.doctor_id
      left join public.hospital_branches b on b.id = c.branch_id
      left join public.hospital_sectors s on s.id = c.sector_id
      left join public.queue_sessions q
        on q.hospital_id = c.id and q.doctor_id = c.doctor_id and q.session_date = day
      where c.linked_hospital_id = p_hospital
    ), '[]'::jsonb));
end $$;

-- ─── Hospital patients (own hospital only, aggregated) ──────────────────────
create or replace function public.hospital_ops_patients(
  p_hospital uuid, p_limit integer default 100, p_offset integer default 0
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not private.owns_hospital(p_hospital) then raise exception 'Hospital permission required'; end if;
  return jsonb_build_object(
    'total', (select count(distinct a.patient_phone)
              from public.appointments a join public.chambers c on c.id = a.hospital_id
              where c.linked_hospital_id = p_hospital and not a.is_reserved
                and a.serial_fee_status not in ('pending','refunded')),
    'patients', coalesce((
      select jsonb_agg(row_to_json(t) order by t.last_visit desc)
      from (
        select a.patient_phone as phone,
               (array_agg(a.patient_name order by a.appointment_date desc))[1] as name,
               (array_agg(a.patient_age order by a.appointment_date desc))[1] as age,
               (array_agg(a.patient_gender order by a.appointment_date desc))[1] as gender,
               count(*)::int as visits,
               count(*) filter (where a.status = 'completed')::int as completed_visits,
               max(a.appointment_date) as last_visit,
               count(distinct a.doctor_id)::int as doctors_seen
        from public.appointments a join public.chambers c on c.id = a.hospital_id
        where c.linked_hospital_id = p_hospital and not a.is_reserved
          and a.serial_fee_status not in ('pending','refunded')
          and coalesce(a.cancelled_by,'') <> 'rescheduled'
        group by a.patient_phone
        order by max(a.appointment_date) desc
        limit least(greatest(coalesce(p_limit,100),1),500)
        offset greatest(coalesce(p_offset,0),0)
      ) t
    ), '[]'::jsonb));
end $$;

-- ─── Hospital billing / serial-fee view ─────────────────────────────────────
-- Collected/uncollected follow utils/analytics.ts: only completed visits
-- settle money; a paid cancelled row is not revenue.
create or replace function public.hospital_ops_billing(
  p_hospital uuid, p_from date default null, p_to date default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  d_to date := coalesce(p_to, (now() at time zone 'Asia/Dhaka')::date);
  d_from date := coalesce(p_from, coalesce(p_to, (now() at time zone 'Asia/Dhaka')::date) - 29);
begin
  if not private.owns_hospital(p_hospital) then raise exception 'Hospital permission required'; end if;
  if d_from > d_to then raise exception 'Start date must be on or before end date'; end if;
  return jsonb_build_object(
    'from', d_from, 'to', d_to,
    'summary', (
      select jsonb_build_object(
        -- Confirmed visits only (pending/refunded checkouts are not visits);
        -- their counts still appear in the serial-fee breakdown below.
        'visits', count(*) filter (where a.serial_fee_status not in ('pending','refunded'))::int,
        'completed', count(*) filter (where a.status = 'completed' and a.serial_fee_status not in ('pending','refunded'))::int,
        'consultation_collected', coalesce(sum(a.fee) filter (where a.status = 'completed' and a.payment_status = 'paid'), 0),
        'consultation_uncollected', coalesce(sum(a.fee) filter (where a.status = 'completed' and a.payment_status <> 'paid'), 0),
        'serial_fee_paid_count', count(*) filter (where a.serial_fee_status = 'paid')::int,
        'serial_fee_paid_amount', coalesce(sum(a.serial_fee_amount) filter (where a.serial_fee_status = 'paid'), 0),
        'serial_fee_free_count', count(*) filter (where a.serial_fee_status = 'free')::int,
        'serial_fee_exempt_count', count(*) filter (where a.serial_fee_status = 'exempt')::int,
        'serial_fee_credit_count', count(*) filter (where a.serial_fee_status = 'credit')::int,
        'serial_fee_pending_count', count(*) filter (where a.serial_fee_status = 'pending')::int,
        'serial_fee_refunded_count', count(*) filter (where a.serial_fee_status = 'refunded')::int,
        'serial_fee_legacy_count', count(*) filter (where a.serial_fee_status = 'legacy')::int
      )
      from public.appointments a join public.chambers c on c.id = a.hospital_id
      where c.linked_hospital_id = p_hospital and not a.is_reserved
        and coalesce(a.cancelled_by,'') <> 'rescheduled'
        and a.appointment_date between d_from and d_to
    ),
    -- The ৳10 chamber-side split owed to assistants (patient-fee or promo funded).
    'assistant_splits', (
      select jsonb_build_object(
        'earned_count', count(*)::int,
        'earned_amount', coalesce(sum(e.amount), 0),
        'paid_amount', coalesce(sum(e.amount) filter (where e.paid_at is not null), 0),
        'awaiting_amount', coalesce(sum(e.amount) filter (where e.paid_at is null), 0),
        'promo_funded_amount', coalesce(sum(e.amount) filter (where e.funding = 'promotion'), 0),
        'patient_fee_funded_amount', coalesce(sum(e.amount) filter (where e.funding = 'patient_fee'), 0)
      )
      from public.assistant_earnings e join public.chambers c on c.id = e.chamber_id
      where c.linked_hospital_id = p_hospital
        and (e.completed_at at time zone 'Asia/Dhaka')::date between d_from and d_to
    ),
    'by_doctor', coalesce((
      select jsonb_agg(row_to_json(t) order by t.doctor_name)
      from (
        select a.doctor_id, coalesce(max(p.full_name), max(a.doctor_name)) as doctor_name,
               count(*)::int as visits,
               count(*) filter (where a.status = 'completed')::int as completed,
               coalesce(sum(a.fee) filter (where a.status = 'completed' and a.payment_status = 'paid'), 0) as collected,
               coalesce(sum(a.fee) filter (where a.status = 'completed' and a.payment_status <> 'paid'), 0) as uncollected,
               count(*) filter (where a.serial_fee_status = 'free')::int as free_bookings,
               count(*) filter (where a.serial_fee_status = 'paid')::int as paid_serial_fees
        from public.appointments a
        join public.chambers c on c.id = a.hospital_id
        left join public.profiles p on p.id = a.doctor_id
        where c.linked_hospital_id = p_hospital and not a.is_reserved
          and a.serial_fee_status not in ('pending','refunded')
          and coalesce(a.cancelled_by,'') <> 'rescheduled'
          and a.appointment_date between d_from and d_to
        group by a.doctor_id
      ) t
    ), '[]'::jsonb));
end $$;

-- ─── Hospital chambers + schedules (view + edit own doctors' chambers) ──────
create or replace function public.hospital_ops_chambers(p_hospital uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not private.owns_hospital(p_hospital) then raise exception 'Hospital permission required'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'chamber_id', c.id, 'doctor_id', c.doctor_id,
      'doctor_name', coalesce(p.full_name, 'Unknown doctor'), 'specialty', p.specialty,
      'hospital_name', c.hospital_name, 'address', c.address, 'status', c.status,
      'consultation_fee', c.consultation_fee, 'fee_report', c.fee_report,
      'daily_booking_limit', c.daily_booking_limit,
      'consultation_duration_minutes', c.consultation_duration_minutes,
      'branch_id', c.branch_id, 'sector_id', c.sector_id,
      'branch_name', b.name, 'sector_name', s.name,
      'schedules', coalesce((
        select jsonb_agg(jsonb_build_object(
          'day_of_week', sc.day_of_week, 'start_time', sc.start_time,
          'end_time', sc.end_time, 'max_patients', sc.max_patients
        ) order by sc.day_of_week)
        from public.schedules sc where sc.chamber_id = c.id
      ), '[]'::jsonb)
    ) order by p.full_name, c.created_at)
    from public.chambers c
    left join public.profiles p on p.id = c.doctor_id
    left join public.hospital_branches b on b.id = c.branch_id
    left join public.hospital_sectors s on s.id = c.sector_id
    where c.linked_hospital_id = p_hospital
  ), '[]'::jsonb);
end $$;

-- Replace one chamber's weekly schedule (+ fee/limit/status) atomically.
-- p_schedules: [{"day":0-6,"start_time":"15:00","end_time":"21:00","max_patients":30}]
create or replace function public.hospital_chamber_schedule_save(
  p_hospital uuid, p_chamber uuid, p_schedules jsonb,
  p_consultation_fee numeric default null, p_daily_booking_limit integer default null,
  p_status text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.chambers; item jsonb; day_names text[] := array['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
begin
  if not private.owns_hospital(p_hospital) then raise exception 'Hospital permission required'; end if;
  select * into c from public.chambers where id = p_chamber and linked_hospital_id = p_hospital for update;
  if c.id is null then raise exception 'Chamber unavailable in this hospital'; end if;
  if p_status is not null and p_status not in ('active','inactive') then raise exception 'Chamber status must be active or inactive'; end if;
  if p_consultation_fee is not null and (p_consultation_fee < 0 or p_consultation_fee > 100000) then raise exception 'Consultation fee out of range'; end if;
  if p_daily_booking_limit is not null and p_daily_booking_limit not between 1 and 500 then raise exception 'Daily booking limit must be 1–500'; end if;
  if jsonb_typeof(coalesce(p_schedules,'[]'::jsonb)) <> 'array' then raise exception 'Schedules must be a list'; end if;
  for item in select * from jsonb_array_elements(coalesce(p_schedules,'[]'::jsonb)) loop
    if coalesce((item->>'day')::int, -1) not between 0 and 6 then raise exception 'Schedule day must be 0 (Sunday) to 6 (Saturday)'; end if;
    if coalesce(item->>'start_time','') !~ '^[0-9]{1,2}:[0-9]{2}\s*(AM|PM)?$'
       or coalesce(item->>'end_time','') !~ '^[0-9]{1,2}:[0-9]{2}\s*(AM|PM)?$'
    then raise exception 'Schedule times must look like 15:00 or 3:00 PM'; end if;
    if coalesce((item->>'max_patients')::int, 0) not between 1 and 500 then raise exception 'Max patients per session must be 1–500'; end if;
  end loop;
  if (select count(distinct (e->>'day')) from jsonb_array_elements(coalesce(p_schedules,'[]'::jsonb)) e)
     <> jsonb_array_length(coalesce(p_schedules,'[]'::jsonb))
  then raise exception 'Each weekday can appear only once'; end if;

  delete from public.schedules where chamber_id = c.id;
  insert into public.schedules (chamber_id, day_of_week, start_time, end_time, max_patients)
  select c.id, day_names[(e->>'day')::int + 1], e->>'start_time', e->>'end_time', (e->>'max_patients')::int
  from jsonb_array_elements(coalesce(p_schedules,'[]'::jsonb)) e;
  update public.chambers set
    consultation_fee = coalesce(p_consultation_fee, consultation_fee),
    daily_booking_limit = coalesce(p_daily_booking_limit, daily_booking_limit),
    status = coalesce(p_status, status)
  where id = c.id;
  insert into public.audit_logs (table_name, record_id, action, changed_by, new_data)
  values ('chambers', c.id::text, 'hospital_chamber_schedule_updated', private.profile_id()::text,
          jsonb_build_object('hospital_id', p_hospital, 'days', jsonb_array_length(coalesce(p_schedules,'[]'::jsonb)),
                             'status', coalesce(p_status, c.status)));
  return public.hospital_ops_chambers(p_hospital);
end $$;

-- ─── Branch / sector edit + delete ──────────────────────────────────────────
-- Data model supports both (FKs cascade/set-null), but deletion is refused
-- while patients are actively queued there or a branch manager is assigned,
-- so a delete can never strand a live queue or a manager account.
create or replace function public.hospital_branch_update(
  p_hospital uuid, p_branch uuid, p_name text, p_address text, p_contact_info text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.hospital_branches;
begin
  if not private.owns_hospital(p_hospital) then raise exception 'Hospital permission required'; end if;
  if length(trim(coalesce(p_name,''))) not between 2 and 160 then raise exception 'Branch name must be 2–160 characters'; end if;
  if length(trim(coalesce(p_address,''))) not between 5 and 300 then raise exception 'Branch address must be 5–300 characters'; end if;
  update public.hospital_branches
     set name = trim(p_name), address = trim(p_address),
         contact_info = nullif(trim(coalesce(p_contact_info,'')),'')
   where id = p_branch and hospital_id = p_hospital
   returning * into b;
  if b.id is null then raise exception 'Branch unavailable in this hospital'; end if;
  insert into public.audit_logs (table_name, record_id, action, changed_by, new_data)
  values ('hospital_branches', b.id::text, 'hospital_branch_updated', private.profile_id()::text,
          jsonb_build_object('hospital_id', p_hospital, 'name', b.name));
  return to_jsonb(b);
end $$;

create or replace function public.hospital_branch_delete(p_hospital uuid, p_branch uuid)
returns void language plpgsql security definer set search_path='' as $$
declare b public.hospital_branches;
begin
  if not private.owns_hospital(p_hospital) then raise exception 'Hospital permission required'; end if;
  select * into b from public.hospital_branches where id = p_branch and hospital_id = p_hospital for update;
  if b.id is null then raise exception 'Branch unavailable in this hospital'; end if;
  if b.manager_id is not null then
    raise exception 'Remove or reassign the branch manager before deleting this branch';
  end if;
  if exists (select 1 from public.appointments a join public.chambers c on c.id = a.hospital_id
             where c.branch_id = p_branch and a.status in ('waiting','late','consulting')
               and a.appointment_date >= (now() at time zone 'Asia/Dhaka')::date) then
    raise exception 'Patients are still queued at this branch. Resolve the queue before deleting it';
  end if;
  delete from public.hospital_branches where id = p_branch;
  insert into public.audit_logs (table_name, record_id, action, changed_by, new_data)
  values ('hospital_branches', p_branch::text, 'hospital_branch_deleted', private.profile_id()::text,
          jsonb_build_object('hospital_id', p_hospital, 'name', b.name));
end $$;

create or replace function public.hospital_sector_update(
  p_hospital uuid, p_sector uuid, p_name text, p_branch uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.hospital_sectors;
begin
  if not private.owns_hospital(p_hospital) then raise exception 'Hospital permission required'; end if;
  if length(trim(coalesce(p_name,''))) not between 2 and 120 then raise exception 'Sector name must be 2–120 characters'; end if;
  if p_branch is not null and not exists (select 1 from public.hospital_branches where id = p_branch and hospital_id = p_hospital) then
    raise exception 'Branch does not belong to this hospital';
  end if;
  update public.hospital_sectors set name = trim(p_name), branch_id = p_branch
   where id = p_sector and hospital_id = p_hospital
   returning * into s;
  if s.id is null then raise exception 'Sector unavailable in this hospital'; end if;
  insert into public.audit_logs (table_name, record_id, action, changed_by, new_data)
  values ('hospital_sectors', s.id::text, 'hospital_sector_updated', private.profile_id()::text,
          jsonb_build_object('hospital_id', p_hospital, 'name', s.name));
  return to_jsonb(s);
end $$;

create or replace function public.hospital_sector_delete(p_hospital uuid, p_sector uuid)
returns void language plpgsql security definer set search_path='' as $$
declare s public.hospital_sectors;
begin
  if not private.owns_hospital(p_hospital) then raise exception 'Hospital permission required'; end if;
  select * into s from public.hospital_sectors where id = p_sector and hospital_id = p_hospital for update;
  if s.id is null then raise exception 'Sector unavailable in this hospital'; end if;
  if exists (select 1 from public.appointments a join public.chambers c on c.id = a.hospital_id
             where c.sector_id = p_sector and a.status in ('waiting','late','consulting')
               and a.appointment_date >= (now() at time zone 'Asia/Dhaka')::date) then
    raise exception 'Patients are still queued in this sector. Resolve the queue before deleting it';
  end if;
  delete from public.hospital_sectors where id = p_sector;
  insert into public.audit_logs (table_name, record_id, action, changed_by, new_data)
  values ('hospital_sectors', p_sector::text, 'hospital_sector_deleted', private.profile_id()::text,
          jsonb_build_object('hospital_id', p_hospital, 'name', s.name));
end $$;

-- ─── Prescription metadata only (no clinical content, any admin) ────────────
create or replace function public.prescription_metadata(p_hospital uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if p_hospital is null then
    if not private.is_admin() then raise exception 'Super admin permission required'; end if;
  elsif not private.owns_hospital(p_hospital) then
    raise exception 'Hospital permission required';
  end if;
  return jsonb_build_object(
    'total', (select count(*)::int from public.prescriptions rx
              left join public.chambers c on c.id = rx.hospital_id
              where p_hospital is null or c.linked_hospital_id = p_hospital),
    'last_30_days', (select count(*)::int from public.prescriptions rx
              left join public.chambers c on c.id = rx.hospital_id
              where (p_hospital is null or c.linked_hospital_id = p_hospital)
                and rx.created_at >= now() - interval '30 days'),
    'by_doctor', coalesce((
      select jsonb_agg(row_to_json(t) order by t.prescriptions desc)
      from (
        select rx.doctor_id, coalesce(max(p.full_name), 'Unknown doctor') as doctor_name,
               count(*)::int as prescriptions, max(rx.date) as last_prescription_date
        from public.prescriptions rx
        left join public.chambers c on c.id = rx.hospital_id
        left join public.profiles p on p.id = rx.doctor_id
        where p_hospital is null or c.linked_hospital_id = p_hospital
        group by rx.doctor_id
        order by count(*) desc
        limit 50
      ) t
    ), '[]'::jsonb));
end $$;

-- ─── Super admin: audit log viewer ──────────────────────────────────────────
create or replace function public.admin_audit_log(
  p_limit integer default 50, p_offset integer default 0,
  p_action text default null, p_table text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not private.is_admin() then raise exception 'Super admin permission required'; end if;
  return jsonb_build_object(
    'total', (select count(*)::int from public.audit_logs
              where (p_action is null or action = p_action)
                and (p_table is null or table_name = p_table)),
    'actions', coalesce((select jsonb_agg(distinct action order by action) from public.audit_logs), '[]'::jsonb),
    'tables', coalesce((select jsonb_agg(distinct table_name order by table_name) from public.audit_logs), '[]'::jsonb),
    'entries', coalesce((
      select jsonb_agg(row_to_json(t) order by t.created_at desc)
      from (
        select a.id, a.table_name, a.record_id, a.action, a.changed_by,
               coalesce(p.full_name, a.changed_by) as changed_by_name,
               p.role as changed_by_role, a.old_data, a.new_data, a.created_at
        from public.audit_logs a
        left join public.profiles p on p.id::text = a.changed_by
        where (p_action is null or a.action = p_action)
          and (p_table is null or a.table_name = p_table)
        order by a.created_at desc
        limit least(greatest(coalesce(p_limit,50),1),200)
        offset greatest(coalesce(p_offset,0),0)
      ) t
    ), '[]'::jsonb));
end $$;

-- ─── Super admin: branch / branch-manager roster ────────────────────────────
create or replace function public.admin_branch_roster()
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not private.is_admin() then raise exception 'Super admin permission required'; end if;
  return coalesce((
    select jsonb_agg(row_to_json(t) order by t.hospital_name, t.branch_name)
    from (
      select b.id as branch_id, b.name as branch_name, b.address, b.contact_info,
             h.id as hospital_id, h.name as hospital_name,
             b.manager_id, m.full_name as manager_name, m.email as manager_email,
             m.registration_status as manager_status,
             (select count(*)::int from public.hospital_sectors s where s.branch_id = b.id) as sector_count,
             (select count(distinct d.doctor_id)::int from public.doctor_hospitals d
               where d.branch_id = b.id and d.is_active) as doctor_count,
             (select count(*)::int from public.chambers c where c.branch_id = b.id and c.status = 'active') as active_chambers,
             b.created_at
      from public.hospital_branches b
      join public.hospitals h on h.id = b.hospital_id
      left join public.profiles m on m.id = b.manager_id
    ) t
  ), '[]'::jsonb);
end $$;

-- ─── Super admin: appointments + revenue ────────────────────────────────────
create or replace function public.admin_appointments_revenue(
  p_from date default null, p_to date default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  d_to date := coalesce(p_to, (now() at time zone 'Asia/Dhaka')::date);
  d_from date := coalesce(p_from, coalesce(p_to, (now() at time zone 'Asia/Dhaka')::date) - 29);
begin
  if not private.is_admin() then raise exception 'Super admin permission required'; end if;
  if d_from > d_to then raise exception 'Start date must be on or before end date'; end if;
  return jsonb_build_object(
    'from', d_from, 'to', d_to,
    'summary', (
      select jsonb_build_object(
        'appointments', count(*) filter (where a.serial_fee_status not in ('pending','refunded'))::int,
        'completed', count(*) filter (where a.status = 'completed' and a.serial_fee_status not in ('pending','refunded'))::int,
        'cancelled', count(*) filter (where a.status = 'cancelled' and a.serial_fee_status not in ('pending','refunded'))::int,
        'no_show', count(*) filter (where a.status = 'no_show' and a.serial_fee_status not in ('pending','refunded'))::int,
        'consultation_collected', coalesce(sum(a.fee) filter (where a.status = 'completed' and a.payment_status = 'paid'), 0),
        'consultation_uncollected', coalesce(sum(a.fee) filter (where a.status = 'completed' and a.payment_status <> 'paid'), 0),
        'serial_fee_paid_count', count(*) filter (where a.serial_fee_status = 'paid')::int,
        'serial_fee_paid_amount', coalesce(sum(a.serial_fee_amount) filter (where a.serial_fee_status = 'paid'), 0),
        'serial_fee_free_count', count(*) filter (where a.serial_fee_status = 'free')::int,
        'serial_fee_refunded_count', count(*) filter (where a.serial_fee_status = 'refunded')::int
      )
      from public.appointments a
      where not a.is_reserved and coalesce(a.cancelled_by,'') <> 'rescheduled'
        and a.appointment_date between d_from and d_to
    ),
    'assistant_splits', (
      select jsonb_build_object(
        'earned_amount', coalesce(sum(e.amount), 0),
        'paid_amount', coalesce(sum(e.amount) filter (where e.paid_at is not null), 0),
        'awaiting_amount', coalesce(sum(e.amount) filter (where e.paid_at is null), 0)
      )
      from public.assistant_earnings e
      where (e.completed_at at time zone 'Asia/Dhaka')::date between d_from and d_to
    ),
    'by_day', coalesce((
      select jsonb_agg(row_to_json(t) order by t.day)
      from (
        select a.appointment_date as day, count(*)::int as appointments,
               count(*) filter (where a.status = 'completed')::int as completed,
               coalesce(sum(a.fee) filter (where a.status = 'completed' and a.payment_status = 'paid'), 0) as collected,
               coalesce(sum(a.serial_fee_amount) filter (where a.serial_fee_status = 'paid'), 0) as serial_fees
        from public.appointments a
        where not a.is_reserved and a.serial_fee_status not in ('pending','refunded')
          and coalesce(a.cancelled_by,'') <> 'rescheduled'
          and a.appointment_date between d_from and d_to
        group by a.appointment_date
      ) t
    ), '[]'::jsonb),
    'by_hospital', coalesce((
      select jsonb_agg(row_to_json(t) order by t.appointments desc)
      from (
        select h.id as hospital_id, h.name as hospital_name,
               count(*)::int as appointments,
               count(*) filter (where a.status = 'completed')::int as completed,
               coalesce(sum(a.fee) filter (where a.status = 'completed' and a.payment_status = 'paid'), 0) as collected,
               coalesce(sum(a.serial_fee_amount) filter (where a.serial_fee_status = 'paid'), 0) as serial_fees
        from public.appointments a
        join public.chambers c on c.id = a.hospital_id
        join public.hospitals h on h.id = c.linked_hospital_id
        where not a.is_reserved and a.serial_fee_status not in ('pending','refunded')
          and coalesce(a.cancelled_by,'') <> 'rescheduled'
          and a.appointment_date between d_from and d_to
        group by h.id, h.name
      ) t
    ), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(row_to_json(t) order by t.created_at desc)
      from (
        select a.id, a.appointment_date, a.serial_number, a.status, a.doctor_name,
               a.hospital_name, a.fee, a.payment_status, a.serial_fee_status,
               a.serial_fee_amount, a.booking_source, a.created_at
        from public.appointments a
        where not a.is_reserved and coalesce(a.cancelled_by,'') <> 'rescheduled'
          and a.appointment_date between d_from and d_to
        order by a.created_at desc
        limit 50
      ) t
    ), '[]'::jsonb));
end $$;

-- ─── Super admin: doctor-count reconciliation ───────────────────────────────
-- Explains total vs public-listed (public_doctors: approved + BMDC-verified
-- + not demo) vs hospital-assigned (active doctor_hospitals link).
create or replace function public.admin_doctor_reconciliation()
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not private.is_admin() then raise exception 'Super admin permission required'; end if;
  return (
    with doctors as (
      select p.id, p.registration_status, p.is_demo,
             exists (select 1 from public.doctor_verifications v
                     where v.doctor_id = p.id and v.bmdc_number = p.bmdc_number) as verified,
             exists (select 1 from public.doctor_hospitals d
                     where d.doctor_id = p.id and d.is_active) as hospital_assigned,
             exists (select 1 from public.doctor_hospitals d
                     where d.doctor_id = p.id and not d.is_active) as inactive_link
      from public.profiles p where p.role = 'DOCTOR'
    )
    select jsonb_build_object(
      'total_doctors', count(*)::int,
      'public_listed', count(*) filter (where registration_status = 'approved' and verified and not is_demo)::int,
      'hospital_assigned', count(*) filter (where hospital_assigned)::int,
      'public_and_assigned', count(*) filter (where registration_status = 'approved' and verified and not is_demo and hospital_assigned)::int,
      'not_public_reasons', jsonb_build_object(
        'pending', count(*) filter (where registration_status = 'pending')::int,
        'rejected', count(*) filter (where registration_status = 'rejected')::int,
        'suspended', count(*) filter (where registration_status = 'suspended')::int,
        'approved_unverified', count(*) filter (where registration_status = 'approved' and not verified and not is_demo)::int,
        'demo', count(*) filter (where is_demo and registration_status = 'approved' and verified)::int,
        'other_status', count(*) filter (where registration_status not in ('pending','rejected','suspended','approved'))::int
      ),
      'unassigned_public', count(*) filter (where registration_status = 'approved' and verified and not is_demo and not hospital_assigned)::int,
      'assigned_not_public', count(*) filter (where hospital_assigned and not (registration_status = 'approved' and verified and not is_demo))::int,
      'inactive_links_only', count(*) filter (where inactive_link and not hospital_assigned)::int,
      'hospitals_total', (select count(*)::int from public.hospitals),
      'hospitals_with_active_doctors', (select count(distinct hospital_id)::int from public.doctor_hospitals where is_active),
      'branches_total', (select count(*)::int from public.hospital_branches),
      'branches_with_manager', (select count(*)::int from public.hospital_branches where manager_id is not null)
    ) from doctors
  );
end $$;

-- ─── Public platform stats: real counts only ────────────────────────────────
-- Counts only, no identities. Hospitals counted are those with at least one
-- actively linked doctor, so an empty/phantom hospital row never inflates it.
create or replace function public.public_platform_stats()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'public_doctors', (select count(*)::int from public.public_doctors),
    'hospitals', (select count(distinct hospital_id)::int from public.doctor_hospitals where is_active),
    'branches', (select count(*)::int from public.hospital_branches b
                 where exists (select 1 from public.doctor_hospitals d
                               where d.hospital_id = b.hospital_id and d.is_active)),
    'completed_visits', (select count(*)::int from public.appointments a
                         join public.profiles p on p.id = a.doctor_id
                         where a.status = 'completed' and not p.is_demo
                           and not a.is_reserved)
  );
$$;

revoke all on function
  public.hospital_profile_update(uuid,text,text,text),
  public.hospital_ops_appointments(uuid,date),
  public.hospital_ops_patients(uuid,integer,integer),
  public.hospital_ops_billing(uuid,date,date),
  public.hospital_ops_chambers(uuid),
  public.hospital_chamber_schedule_save(uuid,uuid,jsonb,numeric,integer,text),
  public.hospital_branch_update(uuid,uuid,text,text,text),
  public.hospital_branch_delete(uuid,uuid),
  public.hospital_sector_update(uuid,uuid,text,uuid),
  public.hospital_sector_delete(uuid,uuid),
  public.prescription_metadata(uuid),
  public.admin_audit_log(integer,integer,text,text),
  public.admin_branch_roster(),
  public.admin_appointments_revenue(date,date),
  public.admin_doctor_reconciliation()
from public, anon;
grant execute on function
  public.hospital_profile_update(uuid,text,text,text),
  public.hospital_ops_appointments(uuid,date),
  public.hospital_ops_patients(uuid,integer,integer),
  public.hospital_ops_billing(uuid,date,date),
  public.hospital_ops_chambers(uuid),
  public.hospital_chamber_schedule_save(uuid,uuid,jsonb,numeric,integer,text),
  public.hospital_branch_update(uuid,uuid,text,text,text),
  public.hospital_branch_delete(uuid,uuid),
  public.hospital_sector_update(uuid,uuid,text,uuid),
  public.hospital_sector_delete(uuid,uuid),
  public.prescription_metadata(uuid),
  public.admin_audit_log(integer,integer,text,text),
  public.admin_branch_roster(),
  public.admin_appointments_revenue(date,date),
  public.admin_doctor_reconciliation()
to authenticated;
revoke all on function public.public_platform_stats() from public;
grant execute on function public.public_platform_stats() to anon, authenticated;
notify pgrst, 'reload schema';
commit;
