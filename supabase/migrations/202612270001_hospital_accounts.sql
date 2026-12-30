begin;
-- Hospital account provisioning uses Supabase Auth on the server, never browser password hashes.
alter table public.profiles add column if not exists managed_hospital_id uuid references public.hospitals(id);
create or replace function public.hospital_account_check(p_actor uuid,p_hospital uuid,p_role text,p_email text,p_branch uuid default null,p_doctor uuid default null) returns void language plpgsql security definer set search_path='' as $$
declare actor public.profiles;
begin
 select * into actor from public.profiles where auth_user_id=p_actor and registration_status='approved';
 if actor.id is null or not (actor.role='SUPER_ADMIN' or (actor.role='HOSPITAL_ADMIN' and exists(select 1 from public.hospitals where id=p_hospital and owner_id=actor.id))) then raise exception 'Hospital account permission required'; end if;
 if not exists(select 1 from public.hospitals where id=p_hospital) then raise exception 'Hospital unavailable'; end if;
 if p_role not in ('HOSPITAL_ADMIN','DOCTOR','ASSISTANT','BRANCH_MANAGER') or p_role is null then raise exception 'Unsupported hospital role'; end if;
 if p_role='HOSPITAL_ADMIN' and actor.role<>'SUPER_ADMIN' then raise exception 'Only the platform administrator assigns hospital owners'; end if;
 if p_email is null or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(p_email)>254 then raise exception 'Valid email required'; end if;
 if exists(select 1 from public.profiles where lower(email)=lower(trim(p_email))) then raise exception 'An account already uses this email. Existing accounts are never overwritten; link an existing doctor from the roster'; end if;
 if p_role='BRANCH_MANAGER' and (p_branch is null or not exists(select 1 from public.hospital_branches where id=p_branch and hospital_id=p_hospital)) then raise exception 'Choose a branch in this hospital'; end if;
 if p_role='ASSISTANT' and (p_doctor is null or not exists(select 1 from public.doctor_hospitals d join public.profiles p on p.id=d.doctor_id where d.hospital_id=p_hospital and d.doctor_id=p_doctor and d.is_active and p.role='DOCTOR')) then raise exception 'Choose a doctor on this hospital roster'; end if;
end $$;
create or replace function public.hospital_account_finalize(p_actor uuid,p_auth uuid,p_hospital uuid,p_role text,p_email text,p_name text,p_phone text default null,p_bmdc text default null,p_specialty text default null,p_branch uuid default null,p_doctor uuid default null) returns uuid language plpgsql security definer set search_path='' as $$
declare member uuid; actor uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_hospital::text,27));
 perform public.hospital_account_check(p_actor,p_hospital,p_role,p_email,p_branch,p_doctor);
 if length(trim(coalesce(p_name,''))) not between 2 and 120 then raise exception 'Full name required (2–120 characters)'; end if;
 if not exists(select 1 from auth.users where id=p_auth and lower(email)=lower(trim(p_email))) then raise exception 'Authentication account mismatch'; end if;
 if exists(select 1 from public.profiles where auth_user_id=p_auth) then raise exception 'Authentication account already linked'; end if;
 if p_role='DOCTOR' and nullif(trim(p_bmdc),'') is null then raise exception 'BMDC number required'; end if;
 if p_role='ASSISTANT' and coalesce(p_phone,'') !~ '^01[3-9][0-9]{8}$' then raise exception 'Assistant needs a valid Bangladesh mobile number'; end if;
 select id into actor from public.profiles where auth_user_id=p_actor;
 insert into public.profiles(auth_user_id,email,full_name,role,registration_status,phone,bmdc_number,specialty,branch_id,parent_id,permissions,managed_hospital_id,rating)
 values(p_auth,lower(trim(p_email)),trim(p_name),p_role,case when p_role in ('DOCTOR','ASSISTANT') then 'pending' else 'approved' end,nullif(trim(p_phone),''),case when p_role='DOCTOR' then trim(p_bmdc) end,p_specialty,case when p_role='BRANCH_MANAGER' then p_branch end,case when p_role='ASSISTANT' then p_doctor end,'{}',p_hospital,0) returning id into member;
 if p_role='DOCTOR' then insert into public.doctor_hospitals(doctor_id,hospital_id,is_active) values(member,p_hospital,true);
 elsif p_role='HOSPITAL_ADMIN' then update public.hospitals set owner_id=member where id=p_hospital;
 elsif p_role='BRANCH_MANAGER' then
  update public.profiles set registration_status='suspended' where id=(select manager_id from public.hospital_branches where id=p_branch) and role='BRANCH_MANAGER';
  update public.hospital_branches set manager_id=member where id=p_branch;
 end if;
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data) values('profiles',member::text,'hospital_account_created',actor::text,jsonb_build_object('hospital_id',p_hospital,'role',p_role));
 return member;
end $$;
revoke all on function public.hospital_account_check(uuid,uuid,text,text,uuid,uuid),public.hospital_account_finalize(uuid,uuid,uuid,text,text,text,text,text,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.hospital_account_check(uuid,uuid,text,text,uuid,uuid),public.hospital_account_finalize(uuid,uuid,uuid,text,text,text,text,text,text,uuid,uuid) to service_role;

create or replace function public.hospital_team(p_hospital uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.owns_hospital(p_hospital) then raise exception 'Hospital account permission required'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'full_name',p.full_name,'email',p.email,'phone',p.phone,'role',p.role,'specialty',p.specialty,'bmdc_number',p.bmdc_number,'registration_status',p.registration_status,'parent_id',p.parent_id,'branch_id',p.branch_id,'is_active',case when p.role='DOCTOR' then coalesce(d.is_active,false) else p.registration_status<>'suspended' end) order by p.full_name)
 from public.profiles p left join public.doctor_hospitals d on d.doctor_id=p.id and d.hospital_id=p_hospital
 where (p.role='DOCTOR' and d.doctor_id is not null) or (p.managed_hospital_id=p_hospital and p.role in ('ASSISTANT','BRANCH_MANAGER'))),'[]'::jsonb);
end $$;
create or replace function public.hospital_link_doctor(p_hospital uuid,p_doctor uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.owns_hospital(p_hospital) then raise exception 'Hospital account permission required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_hospital::text,27));
 if not exists(select 1 from public.public_doctors where id=p_doctor) then raise exception 'Choose a verified doctor'; end if;
 insert into public.doctor_hospitals(doctor_id,hospital_id,is_active) values(p_doctor,p_hospital,true) on conflict(doctor_id,hospital_id) do update set is_active=true;
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data) values('doctor_hospitals',p_doctor::text,'doctor_linked',private.profile_id()::text,jsonb_build_object('hospital_id',p_hospital));
end $$;
create or replace function public.hospital_remove_member(p_hospital uuid,p_member uuid) returns void language plpgsql security definer set search_path='' as $$
declare member public.profiles;
begin
 if not private.owns_hospital(p_hospital) then raise exception 'Hospital account permission required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_hospital::text,27));
 select * into member from public.profiles where id=p_member;
 if member.role='DOCTOR' and exists(select 1 from public.doctor_hospitals where hospital_id=p_hospital and doctor_id=p_member and is_active) then
  -- The insertion guard below shares these locks with booking transactions.
  perform 1 from public.chambers where linked_hospital_id=p_hospital and doctor_id=p_member for update;
  if exists(select 1 from public.appointments a join public.chambers c on c.id=a.hospital_id where c.linked_hospital_id=p_hospital and c.doctor_id=p_member and a.status in ('waiting','late','consulting')) then raise exception 'Resolve this doctor’s active hospital appointments before removal'; end if;
  update public.doctor_hospitals set is_active=false where hospital_id=p_hospital and doctor_id=p_member;
  update public.chambers set status='inactive' where linked_hospital_id=p_hospital and doctor_id=p_member;
  update public.profiles set registration_status='suspended',permissions='{}' where managed_hospital_id=p_hospital and parent_id=p_member and role='ASSISTANT';
 elsif member.managed_hospital_id=p_hospital and member.role in ('ASSISTANT','BRANCH_MANAGER') then
  update public.profiles set registration_status='suspended',permissions='{}' where id=p_member;
  update public.hospital_branches set manager_id=null where hospital_id=p_hospital and manager_id=p_member;
 else raise exception 'Member unavailable in this hospital'; end if;
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data) values('profiles',p_member::text,'hospital_access_removed',private.profile_id()::text,jsonb_build_object('hospital_id',p_hospital));
end $$;
-- A hospital cannot silently grant access to every chamber belonging to a doctor.
-- The doctor explicitly approves the assistant and chooses the existing doctor-wide permissions.
create or replace function public.approve_hospital_assistant(p_assistant uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.profiles a join public.doctor_hospitals d on d.doctor_id=a.parent_id and d.hospital_id=a.managed_hospital_id where a.id=p_assistant and a.role='ASSISTANT' and a.parent_id=private.profile_id() and a.registration_status='pending' and d.is_active) then raise exception 'Pending assistant unavailable'; end if;
 update public.profiles set registration_status='approved',permissions=jsonb_build_object('manage_queue',true,'manage_appointments',true) where id=p_assistant;
end $$;
revoke all on function public.hospital_team(uuid),public.hospital_link_doctor(uuid,uuid),public.hospital_remove_member(uuid,uuid),public.approve_hospital_assistant(uuid) from public,anon;
grant execute on function public.hospital_team(uuid),public.hospital_link_doctor(uuid,uuid),public.hospital_remove_member(uuid,uuid),public.approve_hospital_assistant(uuid) to authenticated;

-- Refuse fresh bookings after removal, including requests already in flight.
create or replace function private.guard_hospital_booking() returns trigger language plpgsql security definer set search_path='' as $$
declare c public.chambers;
begin
 select * into c from public.chambers where id=new.hospital_id for share;
 if c.linked_hospital_id is not null and (c.status<>'active' or not exists(select 1 from public.doctor_hospitals where hospital_id=c.linked_hospital_id and doctor_id=c.doctor_id and is_active)) then raise exception 'Doctor is no longer accepting bookings at this hospital'; end if;
 return new;
end $$;
revoke all on function private.guard_hospital_booking() from public,anon,authenticated;
drop trigger if exists hospital_booking_guard on public.appointments;
create trigger hospital_booking_guard before insert on public.appointments for each row execute function private.guard_hospital_booking();
revoke insert,update,delete on public.doctor_hospitals from authenticated;

create or replace function private.manages_branch(p_hospital uuid,p_branch uuid) returns boolean language sql stable security definer set search_path='' as $$
 select private.owns_hospital(p_hospital) or exists(select 1 from public.hospital_branches b join public.profiles p on p.id=b.manager_id where b.hospital_id=p_hospital and b.id=p_branch and p.id=private.profile_id() and p.role='BRANCH_MANAGER' and p.branch_id=b.id)
$$;
revoke all on function private.manages_branch(uuid,uuid) from public;
grant execute on function private.manages_branch(uuid,uuid) to authenticated;
drop policy if exists branch_sector_management on public.hospital_sectors;
create policy branch_sector_management on public.hospital_sectors for all to authenticated using(private.manages_branch(hospital_id,branch_id)) with check(private.manages_branch(hospital_id,branch_id));

create or replace function public.hospital_workspace(p_hospital uuid,p_branch uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare roster jsonb; requests jsonb; activity jsonb;
begin
 if not private.manages_branch(p_hospital,p_branch) then raise exception 'Hospital workspace permission required'; end if;
 if p_branch is not null and not exists(select 1 from public.hospital_branches where id=p_branch and hospital_id=p_hospital) then raise exception 'Branch unavailable'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('doctor_id',p.id,'branch_id',d.branch_id,'sector_id',d.sector_id,'profiles',jsonb_build_object('id',p.id,'full_name',p.full_name,'specialty',p.specialty,'image_url',p.image_url,'bmdc_number',p.bmdc_number,'rating',coalesce((select avg(r.rating) from public.doctor_reviews r where r.doctor_id=p.id),0),'registration_status',p.registration_status))),'[]') into roster from public.doctor_hospitals d join public.profiles p on p.id=d.doctor_id where d.hospital_id=p_hospital and d.is_active and (p_branch is null or d.branch_id::text=p_branch::text);
 select coalesce(jsonb_agg(to_jsonb(r)||jsonb_build_object('doctor',jsonb_build_object('id',p.id,'full_name',p.full_name,'specialty',p.specialty,'bmdc_number',p.bmdc_number),'branch',jsonb_build_object('name',b.name,'address',b.address),'sector',jsonb_build_object('name',s.name)) order by r.created_at desc),'[]') into requests from public.chamber_requests r join public.profiles p on p.id=r.doctor_id left join public.hospital_branches b on b.id=r.branch_id left join public.hospital_sectors s on s.id=r.sector_id where r.hospital_id=p_hospital and r.status='pending' and (p_branch is null or r.branch_id=p_branch);
 -- Administrative activity contains no patient identities or clinical text and is scoped to this facility.
 select coalesce(jsonb_agg(jsonb_build_object('doctor_id',a.doctor_id,'has_prescription',a.has_prescription,'fee',a.fee,'payment_status',a.payment_status,'status',a.status,'appointment_date',a.appointment_date,'appointment_time',a.appointment_time,'patient_age',null)),'[]') into activity from public.appointments a join public.chambers c on c.id=a.hospital_id where c.linked_hospital_id=p_hospital and (p_branch is null or c.branch_id=p_branch) and not a.is_reserved and coalesce(to_jsonb(a)->>'serial_fee_status','legacy') not in ('pending','refunded') and coalesce(a.cancelled_by,'')<>'rescheduled';
 return jsonb_build_object('roster',roster,'requests',requests,'activity',activity);
end $$;
create or replace function public.review_hospital_request(p_request uuid,p_approve boolean,p_note text default '') returns void language plpgsql security definer set search_path='' as $$
declare r public.chamber_requests; h public.hospitals; b public.hospital_branches;
begin
 select * into r from public.chamber_requests where id=p_request for update;
 if r.id is null or not private.manages_branch(r.hospital_id,r.branch_id) then raise exception 'Request review permission required'; end if;
 if r.status<>'pending' then raise exception 'This request was already reviewed'; end if;
 if not p_approve and length(trim(p_note))<3 then raise exception 'Enter a rejection reason'; end if;
 if p_approve then
  if not exists(select 1 from public.public_doctors where id=r.doctor_id) then raise exception 'Doctor must pass platform verification first'; end if;
  select * into h from public.hospitals where id=r.hospital_id;
  select * into b from public.hospital_branches where id=r.branch_id and hospital_id=h.id;
  if r.branch_id is not null and b.id is null then raise exception 'Branch does not belong to this hospital'; end if;
  if r.sector_id is not null and not exists(select 1 from public.hospital_sectors where id=r.sector_id and hospital_id=h.id and (branch_id is null or branch_id=r.branch_id)) then raise exception 'Sector does not belong to this hospital/branch'; end if;
  insert into public.doctor_hospitals(doctor_id,hospital_id,branch_id,sector_id,is_active) values(r.doctor_id,h.id,r.branch_id,r.sector_id,true) on conflict(doctor_id,hospital_id) do update set branch_id=excluded.branch_id,sector_id=excluded.sector_id,is_active=true;
  insert into public.chambers(doctor_id,hospital_name,address,consultation_fee,linked_hospital_id,branch_id,sector_id,request_id,status) values(r.doctor_id,h.name,coalesce(b.address,h.address),coalesce(r.proposed_fee,0),h.id,r.branch_id,r.sector_id,r.id,'active');
 end if;
 update public.chamber_requests set status=case when p_approve then 'approved' else 'rejected' end,note=p_note,reviewed_by=private.profile_id(),reviewed_at=now() where id=r.id;
 insert into public.audit_logs(table_name,record_id,action,changed_by,new_data) values('chamber_requests',r.id::text,'hospital_request_reviewed',private.profile_id()::text,jsonb_build_object('approved',p_approve));
end $$;
revoke all on function public.hospital_workspace(uuid,uuid),public.review_hospital_request(uuid,boolean,text) from public,anon;
grant execute on function public.hospital_workspace(uuid,uuid),public.review_hospital_request(uuid,boolean,text) to authenticated;
create or replace function private.guard_profile_privileges() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if current_setting('role',true) in ('none','service_role') then return new; end if;
 if tg_op='UPDATE' then
  if new.role='ASSISTANT' and new.managed_hospital_id is not null and new.registration_status='approved' and not exists(select 1 from public.doctor_hospitals where hospital_id=new.managed_hospital_id and doctor_id=new.parent_id and is_active) then raise exception 'Doctor is no longer linked to this hospital'; end if;
  if new.password is distinct from old.password and old.auth_user_id is not null then raise exception 'Use secure account recovery to change this password'; end if;
  if (new.role,new.registration_status,new.parent_id,new.permissions,new.branch_id,new.password) is distinct from (old.role,old.registration_status,old.parent_id,old.permissions,old.branch_id,old.password) then
   if private.is_admin() then return new; end if;
   if old.managed_hospital_id is not null and private.owns_hospital(old.managed_hospital_id) and old.role in ('ASSISTANT','BRANCH_MANAGER') and new.role=old.role and new.parent_id is not distinct from old.parent_id and new.branch_id is not distinct from old.branch_id and new.password is not distinct from old.password and new.registration_status='suspended' and new.permissions='{}'::jsonb then return new; end if;
   if old.role='ASSISTANT' and old.parent_id=private.profile_id() and new.role=old.role and new.parent_id=old.parent_id and new.branch_id is not distinct from old.branch_id then return new; end if;
   if old.role='BRANCH_MANAGER' and new.role=old.role and new.branch_id is not distinct from old.branch_id and exists(select 1 from public.hospital_branches b where b.id=old.branch_id and private.owns_hospital(b.hospital_id)) then return new; end if;
   if old.role='PATIENT' and old.auth_user_id=auth.uid() and new.role='DOCTOR' and new.registration_status='pending' and new.parent_id is null and new.branch_id is null and new.password is not distinct from old.password and new.permissions is not distinct from old.permissions then return new; end if;
   raise exception 'Profile privilege change is not allowed';
  end if;
 end if;
 return new;
end $$;

notify pgrst,'reload schema';
commit;
