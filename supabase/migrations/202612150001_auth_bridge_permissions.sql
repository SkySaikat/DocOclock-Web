begin;
-- RLS bypass does not grant table/column privileges. The server bridge needs
-- these explicit permissions even when a project has restrictive defaults.
grant usage on schema public to service_role;
grant select(id,email,phone,bmdc_number,role,registration_status,password,auth_user_id,full_name)
  on public.profiles to service_role;
grant update(auth_user_id) on public.profiles to service_role;
grant insert(name,email,message) on public.contact_messages to service_role;
-- No browser-role privileges or policies are changed.
notify pgrst,'reload schema';
commit;
