import { UserRole } from '../types';
import { roleHome } from './routes';

export interface RoleGuardDecision {
  allowed: boolean;
  /** Where a denied user is sent: their own dashboard, or sign-in. */
  redirectTo: string | null;
  message: string | null;
}

/**
 * Pure role-guard decision from the *server* profile. Client role state is
 * never trusted: callers pass the role/status returned by ensure_my_profile.
 */
export function resolveRoleGuard(input: {
  expectedRole: UserRole;
  serverRole?: string | null;
  serverStatus?: string | null;
}): RoleGuardDecision {
  const { expectedRole, serverRole, serverStatus } = input;
  if (!serverRole) {
    return {
      allowed: false,
      redirectTo: '/login',
      message: 'Please sign in to continue.',
    };
  }
  if (serverStatus !== 'approved') {
    return {
      allowed: false,
      redirectTo: '/login',
      message: 'Your account is awaiting approval.',
    };
  }
  if (serverRole !== expectedRole) {
    return {
      allowed: false,
      redirectTo: roleHome(serverRole),
      message: 'That page belongs to a different account type. You have been returned to your own dashboard.',
    };
  }
  return { allowed: true, redirectTo: null, message: null };
}

export const ALL_ROLES: UserRole[] = [
  UserRole.PATIENT,
  UserRole.DOCTOR,
  UserRole.ASSISTANT,
  UserRole.HOSPITAL_ADMIN,
  UserRole.BRANCH_MANAGER,
  UserRole.SUPER_ADMIN,
];
