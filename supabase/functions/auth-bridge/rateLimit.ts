/**
 * Rate-limit policy for auth-bridge (PR 1 audit, finding 14).
 *
 * Before: `account:<identifier>` allowed 10 attempts/15 min from anywhere,
 * so anyone who knew a doctor's public BMDC number could lock that doctor
 * out with 10 wrong passwords; and `ip:<ip>` allowed only 60 attempts/15
 * min across every action, so a whole clinic behind one NAT address shared
 * a 60-login budget (Google/contact/recovery ate into it too — with no
 * identifier they fell back to a 10/15-min `action:ip` account key).
 *
 * Now the tight limit is per account+IP pair: an attacker burns only their
 * own source's budget for that account, never the doctor's. Brute force
 * from one source is still capped at 10 tries/15 min per account, and
 * credential stuffing across accounts from one source is capped by the
 * per-action IP budget. A much higher per-account cap bounds guessing spread
 * over many IPs. It is checked last, so a source already over its own limit
 * cannot use up the account's budget and lock the doctor out by itself.
 *
 * Limits must stay <= 100: public.consume_auth_attempt rejects larger
 * limits (202612140002_auth_rate_limit.sql), and returning false there
 * would 429 every request until a migration raised the bound.
 */
export interface RateLimitBucket {
  key: string;
  limit: number;
  windowSeconds: number;
}

/**
 * One spelling per account, used for both the rate-limit key and the lookup.
 * Doctors are looked up with ilike, where % _ * and \ are pattern characters:
 * left in, `a-1%` would match A-1 while counting as a different account.
 */
export function loginIdentifier(action: string, role: string, raw: string): string {
  const identifier = raw.trim().toLowerCase();
  return action === 'login' && role === 'DOCTOR' ? identifier.replace(/[%_*\\]/g, '').trim() : identifier;
}

export const RATE_LIMIT_WINDOW_SECONDS = 900;

export function rateLimitBuckets(action: string, identifier: string, ip: string): RateLimitBucket[] {
  const windowSeconds = RATE_LIMIT_WINDOW_SECONDS;
  switch (action) {
    case 'login':
      return [
        { key: `account-ip:${identifier}:${ip}`, limit: 10, windowSeconds },
        { key: `ip:login:${ip}`, limit: 100, windowSeconds },
        { key: `account:login:${identifier}`, limit: 100, windowSeconds },
      ];
    case 'recovery':
      return [
        { key: `account-ip:recovery:${identifier}:${ip}`, limit: 5, windowSeconds },
        { key: `ip:recovery:${ip}`, limit: 100, windowSeconds },
      ];
    case 'google':
      // No identifier yet; the Google token is verified server-side.
      return [{ key: `ip:google:${ip}`, limit: 100, windowSeconds }];
    case 'contact':
      // Spam cap only; separate bucket so it cannot eat the login budget.
      return [{ key: `ip:contact:${ip}`, limit: 20, windowSeconds }];
    default:
      return [{ key: `ip:${action}:${ip}`, limit: 100, windowSeconds }];
  }
}
