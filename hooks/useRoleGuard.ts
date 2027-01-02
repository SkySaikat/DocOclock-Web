import { useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { UserRole } from '../types';
import { resolveRoleGuard, RoleGuardDecision } from '../utils/roleGuard';

export type RoleGuardState =
  | { status: 'checking' }
  | { status: 'allowed' }
  | { status: 'denied'; decision: RoleGuardDecision };

/**
 * Verifies the signed-in user's role against the server profile
 * (ensure_my_profile), never client state. A wrong-role user is denied with
 * a redirect to their own dashboard; they are not logged out. Only a
 * missing/unapproved server profile sends them to sign-in.
 */
export const useRoleGuard = (expectedRole: UserRole): RoleGuardState => {
  const [state, setState] = useState<RoleGuardState>({ status: 'checking' });

  useEffect(() => {
    let active = true;
    setState({ status: 'checking' });
    (async () => {
      try {
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (!active) return;
        if (authError || !user) {
          setState({ status: 'denied', decision: resolveRoleGuard({ expectedRole }) });
          return;
        }
        const { data, error } = await supabase.rpc('ensure_my_profile');
        if (!active) return;
        if (error || !data) {
          setState({ status: 'denied', decision: resolveRoleGuard({ expectedRole }) });
          return;
        }
        const decision = resolveRoleGuard({
          expectedRole,
          serverRole: data.role,
          serverStatus: data.registration_status,
        });
        setState(decision.allowed ? { status: 'allowed' } : { status: 'denied', decision });
      } catch {
        if (active) setState({ status: 'denied', decision: resolveRoleGuard({ expectedRole }) });
      }
    })();
    return () => { active = false; };
  }, [expectedRole]);

  return state;
};
