begin;
create table if not exists private.auth_rate_limits(key text primary key, started_at timestamptz not null default now(), attempts int not null default 0);
revoke all on private.auth_rate_limits from public,anon,authenticated;
create or replace function public.consume_auth_attempt(p_key text,p_limit int,p_window_seconds int) returns boolean language plpgsql security definer set search_path='' as $$
declare n int;
begin
 if length(p_key)<>64 or p_limit not between 1 and 100 or p_window_seconds not between 60 and 3600 then return false; end if;
 insert into private.auth_rate_limits(key,attempts) values(p_key,1)
 on conflict(key) do update set attempts=case when private.auth_rate_limits.started_at<now()-make_interval(secs=>p_window_seconds) then 1 else private.auth_rate_limits.attempts+1 end,
 started_at=case when private.auth_rate_limits.started_at<now()-make_interval(secs=>p_window_seconds) then now() else private.auth_rate_limits.started_at end
 returning attempts into n;
 return n<=p_limit;
end $$;
revoke all on function public.consume_auth_attempt(text,int,int) from public,anon,authenticated;
grant execute on function public.consume_auth_attempt(text,int,int) to service_role;
commit;
