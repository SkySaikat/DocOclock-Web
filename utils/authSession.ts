/**
 * Classify session-refresh failures (PR 1 audit, finding 10).
 *
 * Only a server-side auth rejection may sign the user out. A network drop,
 * timeout, rate limit or 5xx from Supabase Auth / PostgREST is transient:
 * the stored session is probably still valid, so the UI must keep the
 * current profile and retry instead of dumping a doctor back to login
 * mid-queue because the clinic Wi-Fi blinked.
 */
const REJECTION_CODES = new Set([
  'invalid_jwt',
  'session_not_found',
  'session_expired',
  'refresh_token_not_found',
  'refresh_token_already_used',
  'user_not_found',
  'user_banned',
  'bad_jwt',
  'no_authorization',
  // PostgREST: JWT expired / invalid claims.
  'PGRST301',
  'PGRST302',
]);

const REJECTION_MESSAGES =
  /auth session missing|session (?:not found|expired)|invalid (?:jwt|token|refresh token)|refresh token (?:not found|already used)|user not found|jwt expired/i;

export function isAuthRejection(error: unknown): boolean {
  if (!error) return false;
  const e = error as { status?: unknown; code?: unknown; name?: unknown; message?: unknown };
  const status = typeof e.status === 'number' ? e.status : undefined;
  const code = typeof e.code === 'string' ? e.code : '';
  const name = typeof e.name === 'string' ? e.name : '';
  const message = typeof e.message === 'string' ? e.message : '';

  // Explicit transient signals win over everything else: fetch failures
  // (AuthRetryableFetchError carries status 0), timeouts/aborts, 429, 5xx.
  if (name === 'AuthRetryableFetchError' || name === 'AbortError' || name === 'TimeoutError') return false;
  if (status === 0 || status === 408 || status === 429 || (status !== undefined && status >= 500)) return false;
  if (/failed to fetch|network|timed? ?out|abort/i.test(message) && status === undefined) return false;

  if (REJECTION_CODES.has(code)) return true;
  if (name === 'AuthSessionMissingError') return true;
  if (status === 401 || status === 403) return true;
  // getUser() with no/expired session surfaces as a 400 with these messages;
  // other 400s (bad request shape) are not proof the session is dead.
  if ((status === 400 || status === undefined) && REJECTION_MESSAGES.test(message)) return true;
  return false;
}
