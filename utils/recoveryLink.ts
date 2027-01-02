import type { SupabaseClient } from '@supabase/supabase-js';

export const invalidRecoveryLink = 'This link is missing, expired, or already used. Request a fresh email and open the newest link in the browser where you requested it.';

/** Use only the session proved by this link, even when another account is already signed in. */
export async function exchangeRecoveryLink(auth: SupabaseClient['auth'], url: URL) {
  const query = url.searchParams;
  const fragment = new URLSearchParams(url.hash.slice(1));
  if (query.has('error') || fragment.has('error') || query.has('error_code') || fragment.has('error_code')) throw new Error(invalidRecoveryLink);

  const code = query.get('code');
  const hash = query.get('token_hash');
  const access = fragment.get('access_token');
  const refresh = fragment.get('refresh_token');
  let result;
  if (code) result = await auth.exchangeCodeForSession(code);
  else if (hash && ['recovery','invite'].includes(query.get('type') || '')) result = await auth.verifyOtp({type:query.get('type') as 'recovery'|'invite', token_hash:hash});
  else if (access && refresh && ['recovery','invite'].includes(fragment.get('type') || '')) result = await auth.setSession({access_token:access, refresh_token:refresh});
  else throw new Error(invalidRecoveryLink);

  if (result.error || !result.data.user || !result.data.session) throw new Error(invalidRecoveryLink);
  return result.data.user.id;
}
