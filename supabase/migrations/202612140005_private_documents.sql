begin;
create or replace function public.complete_registration(p_data jsonb,p_role text) returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.profiles;
begin
 perform public.ensure_my_profile();
 select * into p from public.profiles where auth_user_id=auth.uid() for update;
 if p.role<>'PATIENT' or p_role not in ('PATIENT','DOCTOR') then raise exception 'Registration not available'; end if;
 if length(trim(p_data->>'name')) not between 2 and 120 then raise exception 'Enter your full name'; end if;
 if p_role='DOCTOR' and (split_part(coalesce(p_data->>'idPhotoUrl',''),'/',1)<>p.id::text or not exists(select 1 from storage.objects where bucket_id='doctor-id-photos' and name=p_data->>'idPhotoUrl')) then raise exception 'Upload your ID document after verifying your email'; end if;
 if p_role='DOCTOR' and nullif(trim(p_data->>'bmdcNumber'),'') is null then raise exception 'BMDC number required'; end if;
 update public.profiles set full_name=trim(p_data->>'name'), phone=nullif(p_data->>'phone',''),age=nullif(p_data->>'age','')::int,
  gender=p_data->>'gender',role=p_role,registration_status=case when p_role='DOCTOR' then 'pending' else 'approved' end,
  bmdc_number=case when p_role='DOCTOR' then trim(p_data->>'bmdcNumber') else null end,
  id_photo_url=case when p_role='DOCTOR' then p_data->>'idPhotoUrl' else p.id_photo_url end,
  specialty=p_data->>'specialty',degrees=p_data->>'degrees',rating=0
  where id=p.id returning * into p;
 return to_jsonb(p)-'password'-'id_photo_url';
end $$;
revoke all on function public.complete_registration(jsonb,text) from public,anon;
grant execute on function public.complete_registration(jsonb,text) to authenticated;


update storage.buckets set file_size_limit=10485760,allowed_mime_types=array['image/jpeg','image/png','image/webp'] where id in ('avatars','doctor-id-photos');
notify pgrst,'reload schema';
commit;
