begin;
-- Existing staff-management screens may provision legacy hashes, but never read them.
-- The login bridge verifies them server-side and migrates the account to Supabase Auth.
grant insert(full_name,email,phone,role,registration_status,password,parent_id,permissions,branch_id) on public.profiles to authenticated;
grant update(role,registration_status,password,parent_id,permissions,branch_id,bmdc_number) on public.profiles to authenticated;
grant delete on public.profiles to authenticated;
create policy staff_profile_read on public.profiles for select to authenticated using(role='BRANCH_MANAGER' and exists(select 1 from public.hospital_branches b where b.id=branch_id and private.owns_hospital(b.hospital_id)));
create policy staff_profile_insert on public.profiles for insert to authenticated with check(
 private.is_admin() or
 (role='ASSISTANT' and parent_id=private.profile_id() and exists(select 1 from public.profiles p where p.id=private.profile_id() and p.role='DOCTOR')) or
 (role='BRANCH_MANAGER' and exists(select 1 from public.hospital_branches b where b.id=branch_id and private.owns_hospital(b.hospital_id)))
);
create policy staff_profile_update on public.profiles for update to authenticated using(private.is_admin() or (role='ASSISTANT' and parent_id=private.profile_id()) or (role='BRANCH_MANAGER' and exists(select 1 from public.hospital_branches b where b.id=branch_id and private.owns_hospital(b.hospital_id)))) with check(private.is_admin() or (role='ASSISTANT' and parent_id=private.profile_id()) or (role='BRANCH_MANAGER' and exists(select 1 from public.hospital_branches b where b.id=branch_id and private.owns_hospital(b.hospital_id))));
create policy remove_assistant on public.profiles for delete to authenticated using(role='ASSISTANT' and parent_id=private.profile_id());
create or replace function private.guard_profile_privileges() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if current_setting('role',true) in ('none','service_role') then return new; end if;
 if tg_op='UPDATE' then
  if new.password is distinct from old.password and old.auth_user_id is not null then raise exception 'Use secure account recovery to change this password'; end if;
  if (new.role,new.registration_status,new.parent_id,new.permissions,new.branch_id,new.password) is distinct from (old.role,old.registration_status,old.parent_id,old.permissions,old.branch_id,old.password) then
   if private.is_admin() then return new; end if;
   if old.role='ASSISTANT' and old.parent_id=private.profile_id() and new.role=old.role and new.parent_id=old.parent_id and new.branch_id is not distinct from old.branch_id then return new; end if;
   if old.role='BRANCH_MANAGER' and new.role=old.role and new.branch_id is not distinct from old.branch_id and exists(select 1 from public.hospital_branches b where b.id=old.branch_id and private.owns_hospital(b.hospital_id)) then return new; end if;
   if old.role='PATIENT' and old.auth_user_id=auth.uid() and new.role='DOCTOR' and new.registration_status='pending' and new.parent_id is null and new.branch_id is null and new.password is not distinct from old.password and new.permissions is not distinct from old.permissions then return new; end if;
   raise exception 'Profile privilege change is not allowed';
  end if;
 end if;
 return new;
end $$;
revoke all on function private.guard_profile_privileges() from public,anon,authenticated;
create trigger guard_profile_privileges before update on public.profiles for each row execute function private.guard_profile_privileges();
create policy doctor_hospital_link on public.doctor_hospitals for all to authenticated using(doctor_id=private.profile_id() or private.owns_hospital(hospital_id)) with check(doctor_id=private.profile_id() or private.owns_hospital(hospital_id));

-- One transaction stores the prescription, medicine rows, and appointment handoff.
create or replace function public.save_prescription(p_rx jsonb) returns void language plpgsql security definer set search_path='' as $$
declare a public.appointments; m jsonb; rxid text;
begin
 select * into a from public.appointments where id=(p_rx->>'appointmentId')::uuid for update;
 if a.id is null or a.doctor_id is distinct from private.profile_id() then raise exception 'Not authorized to prescribe for this appointment'; end if;
 if a.status not in ('consulting','completed') then raise exception 'Start the consultation before issuing a prescription'; end if;
 rxid=p_rx->>'id';
 if length(rxid) not between 4 and 100 or jsonb_typeof(p_rx->'medicines')<>'array' or jsonb_array_length(p_rx->'medicines')>100 then raise exception 'Invalid prescription'; end if;
 if exists(select 1 from public.prescriptions where id=rxid and appointment_id=a.id) then return; end if;
 insert into public.prescriptions(id,appointment_id,doctor_id,patient_id,hospital_id,date,diagnosis,clinical_findings,tests_recommended,follow_up_date,notes)
 values(rxid,a.id,a.doctor_id,a.patient_id,a.hospital_id,(now() at time zone 'Asia/Dhaka')::date,p_rx->>'diagnosis',p_rx->>'clinicalFindings',p_rx->>'testsRecommended',nullif(p_rx->>'followUpDate','')::date,p_rx->>'notes');
 for m in select value from jsonb_array_elements(p_rx->'medicines') loop
  if nullif(trim(m->>'name'),'') is null or (m->>'durationDays')::int not between 1 and 3650 or m->>'beforeAfterMeal' not in ('before','after') then raise exception 'Invalid prescription medicine'; end if;
  insert into public.prescription_medicines(prescription_id,name,dosage,duration_days,before_after_meal,start_date) values(rxid,m->>'name',m->>'dosage',(m->>'durationDays')::int,m->>'beforeAfterMeal',(m->>'startDate')::date);
 end loop;
 update public.appointments set has_prescription=true,prescription_id=rxid where id=a.id;
end $$;
revoke all on function public.save_prescription(jsonb) from public,anon;
grant execute on function public.save_prescription(jsonb) to authenticated;
-- Ad-hoc partial inserts no longer bypass the prescription transaction.
revoke insert,update,delete on public.prescriptions,public.prescription_medicines from authenticated;
commit;
