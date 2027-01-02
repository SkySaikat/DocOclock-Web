begin;
-- save_prescription dropped the strength, route and exact instruction the
-- editor sends. Older rows keep null: their wording was never stored.
alter table public.prescription_medicines
 add column if not exists strength text,
 add column if not exists route text,
 add column if not exists instruction text;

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
  if nullif(trim(m->>'name'),'') is null or (m->>'durationDays')::int not between 1 and 3650 or m->>'beforeAfterMeal' not in ('before','after') or greatest(length(m->>'strength'),length(m->>'route'),length(m->>'instruction'))>200 then raise exception 'Invalid prescription medicine'; end if;
  insert into public.prescription_medicines(prescription_id,name,dosage,duration_days,before_after_meal,start_date,strength,route,instruction) values(rxid,m->>'name',m->>'dosage',(m->>'durationDays')::int,m->>'beforeAfterMeal',(m->>'startDate')::date,nullif(trim(m->>'strength'),''),nullif(trim(m->>'route'),''),nullif(trim(m->>'instruction'),''));
 end loop;
 update public.appointments set has_prescription=true,no_prescription=false,prescription_id=rxid,status=case when coalesce((p_rx->>'completeAppointment')::boolean,false) then 'completed' else status end where id=a.id;
end $$;
revoke all on function public.save_prescription(jsonb) from public,anon;
grant execute on function public.save_prescription(jsonb) to authenticated;
commit;
notify pgrst,'reload schema';
