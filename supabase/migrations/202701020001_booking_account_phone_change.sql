begin;
-- PR 1 audit (smaller items): changing the verified mobile blocked paid
-- booking forever. private.booking_accounts is keyed by mobile with a
-- unique profile_id, so after a phone change ensure_booking_account's
-- insert conflicted on profile_id, the lookup by the new mobile found
-- nothing, and every quote/booking raised "already linked to another
-- patient profile". Re-link the existing account row to the newly verified
-- mobile instead, preserving free_used/credit_balance/free_expires_at so a
-- number change can never reset the free allowance or lose credits. A
-- mobile already linked to a DIFFERENT profile is still refused.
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
 -- Serialize per profile so a concurrent quote/booking cannot race the re-link.
 perform pg_advisory_xact_lock(hashtextextended('booking-account:'||p.id::text,0));
 select * into account from private.booking_accounts where profile_id=p.id for update;
 if account.profile_id is not null then
  if account.mobile<>verified_mobile then
   if exists(select 1 from private.booking_accounts where mobile=verified_mobile and profile_id<>p.id) then
    raise exception 'This verified mobile is already linked to another patient profile. Contact support';
   end if;
   update private.booking_accounts set mobile=verified_mobile where profile_id=p.id returning * into account;
  end if;
  return account;
 end if;
 select free_months into months from private.serial_pricing_settings where id;
 insert into private.booking_accounts(mobile,profile_id,free_expires_at) values(verified_mobile,p.id,p.created_at+make_interval(months=>months)) on conflict do nothing;
 select * into account from private.booking_accounts where mobile=verified_mobile and profile_id=p.id;
 if account.profile_id is null then raise exception 'This verified mobile is already linked to another patient profile. Contact support'; end if;
 return account;
end $$;
revoke all on function private.ensure_booking_account() from public,anon,authenticated;
commit;
notify pgrst,'reload schema';
