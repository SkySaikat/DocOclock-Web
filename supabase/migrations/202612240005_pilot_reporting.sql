begin;
create or replace function public.pilot_weekly_report(p_from date,p_to date) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if not private.is_admin() then raise exception 'Administrator reporting access required'; end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>90 then raise exception 'Choose a reporting period of at most 90 days'; end if;
 with visits as (select * from public.appointments where appointment_date between p_from and p_to and not is_reserved and serial_fee_status not in ('pending','refunded') and coalesce(cancelled_by,'')<>'rescheduled'),
 counts as (select count(*) total,count(*) filter(where booking_source='online') online,count(*) filter(where booking_source='walk_in') walk_in,count(*) filter(where booking_source='phone') phone,
 count(*) filter(where serial_fee_status='free') free,count(*) filter(where serial_fee_status in ('paid','credit')) paid_or_credit,count(*) filter(where status='completed') completed,
 count(*) filter(where status='no_show' and serial_fee_status='free') free_no_show,count(*) filter(where status='no_show' and serial_fee_status in ('paid','credit')) paid_no_show,
 count(*) filter(where status='expired') expired,count(distinct hospital_id) chambers from visits),
 credits as (select coalesce(sum(amount),0) amount from public.serial_fee_ledger where event in ('restored','late_payment_credit') and (created_at at time zone 'Asia/Dhaka')::date between p_from and p_to),
 earnings as (select coalesce(sum(amount),0) accrued,coalesce(sum(amount) filter(where paid_at is not null),0) paid from public.assistant_earnings where (completed_at at time zone 'Asia/Dhaka')::date between p_from and p_to)
 select to_jsonb(counts)||jsonb_build_object('from',p_from,'to',p_to,'creditedAmount',credits.amount,'assistantAccrued',earnings.accrued,'assistantPaid',earnings.paid,'reviewFlags',(select count(*) from public.booking_review_flags where reviewed_at is null)) into result from counts,credits,earnings;
 return result;
end $$;
revoke all on function public.pilot_weekly_report(date,date) from public,anon;
grant execute on function public.pilot_weekly_report(date,date) to authenticated;
-- Weekly payout reports include every eligible row in the chosen period, under participant RLS.
create or replace function public.assistant_weekly_report(p_from date,p_to date) returns table(week_start date,assistant_id uuid,earned bigint,recorded_paid bigint,awaiting_payout bigint,visits bigint) language sql stable security invoker set search_path='' as $$
 select date_trunc('week',completed_at at time zone 'Asia/Dhaka')::date,assistant_id,sum(amount)::bigint,coalesce(sum(amount) filter(where paid_at is not null),0)::bigint,coalesce(sum(amount) filter(where paid_at is null),0)::bigint,count(*)
 from public.assistant_earnings where (completed_at at time zone 'Asia/Dhaka')::date between p_from and p_to and p_to-p_from between 0 and 90 group by 1,2 order by 1 desc,2;
$$;
revoke all on function public.assistant_weekly_report(date,date) from public,anon;
grant execute on function public.assistant_weekly_report(date,date) to authenticated;
notify pgrst,'reload schema';
commit;
