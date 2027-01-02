import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { filterNotificationsForRecipient, notificationDedupeKey } from '../utils/notifications';
import { resolveRoleGuard, ALL_ROLES } from '../utils/roleGuard';
import { routeRedirect, roleHome } from '../utils/routes';
import { UserRole } from '../types';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const migration = read('supabase/migrations/202701010003_notifications_auth_hardening.sql');

describe('notification dedupe keys', () => {
  it('collapses appointment status toggling for one recipient+entity', () => {
    const base = { recipient_id: 'patient-1', metadata: { appointment_id: 'appt-1' } };
    const keys = ['appointment_booked', 'appointment_late', 'appointment_waiting', 'appointment_consulting', 'appointment_cancelled']
      .map(type => notificationDedupeKey({ ...base, type }));
    expect(new Set(keys).size).toBe(1);
  });
  it('separates recipients, entities and non-appointment types', () => {
    const a = notificationDedupeKey({ recipient_id: 'p1', type: 'approval_status', metadata: { entity_id: 'p1' } });
    const b = notificationDedupeKey({ recipient_id: 'p2', type: 'approval_status', metadata: { entity_id: 'p1' } });
    const c = notificationDedupeKey({ recipient_id: 'p1', type: 'chamber_request_status', metadata: { entity_id: 'p1' } });
    const d = notificationDedupeKey({ recipient_id: 'p1', type: 'approval_status', metadata: { entity_id: 'other' } });
    expect(new Set([a, b, c, d]).size).toBe(4);
  });
  it('honours an explicit server dedupe key and returns null without entity', () => {
    expect(notificationDedupeKey({ recipient_id: 'p1', type: 'x', dedupe_key: 'account-status:p1' }))
      .toBe('p1:account-status:p1');
    expect(notificationDedupeKey({ recipient_id: 'p1', type: 'system', metadata: {} })).toBeNull();
  });
});

describe('notification recipient isolation (cross-role / cross-org)', () => {
  const rows = [
    { id: '1', recipient_id: 'doctor-a', metadata: { hospital_id: 'hosp-1' } },
    { id: '2', recipient_id: 'assistant-a', metadata: { hospital_id: 'hosp-1' } },
    { id: '3', recipient_id: 'hospital-admin-b', metadata: { hospital_id: 'hosp-2' } },
    { id: '4', recipient_id: 'patient-a', metadata: { hospital_id: 'hosp-1' } },
  ];
  it('only the exact recipient sees a row, whatever role/org they share', () => {
    expect(filterNotificationsForRecipient(rows, 'doctor-a').map(r => r.id)).toEqual(['1']);
    expect(filterNotificationsForRecipient(rows, 'assistant-a').map(r => r.id)).toEqual(['2']);
    expect(filterNotificationsForRecipient(rows, 'hospital-admin-b').map(r => r.id)).toEqual(['3']);
    expect(filterNotificationsForRecipient(rows, 'super-admin')).toEqual([]);
    expect(filterNotificationsForRecipient(rows, undefined)).toEqual([]);
    expect(filterNotificationsForRecipient(null, 'doctor-a')).toEqual([]);
  });
  it('migration re-asserts recipient-scoped RLS with no client insert path', () => {
    expect(migration).toMatch(/own_notifications[\s\S]*recipient_id = private\.profile_id\(\)/);
    expect(migration).toMatch(/read_notification[\s\S]*recipient_id = private\.profile_id\(\)/);
    expect(migration).toMatch(/revoke all on public\.notifications from public, anon, authenticated/);
    expect(migration).not.toMatch(/grant insert on public\.notifications/);
  });
});

describe('server-side dedupe + approval notices (migration)', () => {
  it('dedupes before insert with advisory lock and window update', () => {
    expect(migration).toMatch(/create trigger dedupe_notification before insert on public\.notifications/);
    expect(migration).toMatch(/pg_advisory_xact_lock/);
    expect(migration).toMatch(/appointment:' \|\| entity \|\| ':status'/);
  });
  it('doctor is not notified of own walk-in/status actions', () => {
    expect(migration).toMatch(/tg_op <> 'INSERT' or actor is distinct from new\.doctor_id/);
  });
  it('approval notices come from server triggers, not client inserts', () => {
    expect(migration).toMatch(/create trigger notify_registration_status/);
    expect(migration).toMatch(/create trigger notify_chamber_request_status/);
    expect(migration).toMatch(/create trigger notify_hospital_registration_status/);
    for (const file of ['hooks/useSuperAdminData.ts', 'storage.ts', 'views/patient/DoctorProfile.tsx']) {
      expect(read(file), file).not.toMatch(/from\('notifications'\)\.insert/);
    }
    expect(read('hooks/useSuperAdminData.ts')).not.toMatch(/createNotification/);
    expect(read('storage.ts')).not.toMatch(/export async function createNotification/);
  });
});

describe('verification bypass removal', () => {
  it('server blocks doctor approval without a verification record', () => {
    expect(migration).toMatch(/require_doctor_verification_record/);
    expect(migration).toMatch(/Doctor approval requires a recorded BMDC verification/);
    expect(migration).toMatch(/create or replace function public\.set_user_registration_status/);
  });
  it('admin UI blocks the status flip and explains the queue route', () => {
    const modal = read('components/admin/AdminProfileModal.tsx');
    expect(modal).toMatch(/doctorApprovalBlocked/);
    expect(modal).toMatch(/Pending Doctor Approvals queue/);
    expect(modal).toMatch(/disabled=\{isProcessing \|\| doctorApprovalBlocked\}/);
  });
  it('status changes go through the audited RPC, not direct table updates', () => {
    const hook = read('hooks/useSuperAdminData.ts');
    expect(hook).toMatch(/rpc\('set_user_registration_status'/);
    expect(hook).not.toMatch(/update\(\{ registration_status/);
  });
});

describe('browser bcrypt password writes removed', () => {
  it('no browser bundle path imports bcryptjs', () => {
    for (const file of [
      'components/doctor/AssistantManager.tsx',
      'hooks/useSuperAdminData.ts',
      'utils/staffAccounts.ts',
      'AuthContext.tsx',
      'storage.ts',
    ]) {
      expect(read(file), file).not.toMatch(/bcrypt/);
    }
  });
  it('assistants are invited and admin reset calls the staff-account Edge Function', () => {
    expect(read('components/doctor/AssistantManager.tsx')).toMatch(/inviteDoctorAssistant/);
    expect(read('hooks/useSuperAdminData.ts')).toMatch(/resetUserPasswordViaServer/);
    expect(read('utils/staffAccounts.ts')).toMatch(/functions\.invoke\('staff-account'/);
    const fn = read('supabase/functions/staff-account/index.ts');
    expect(fn).toMatch(/auth\.admin\.createUser/);
    expect(fn).toMatch(/auth\.admin\.updateUserById/);
    // create_assistant is retired (410): invite flow replaced the second,
    // password-setting staff-creation path, so its finalize RPC is gone here.
    expect(fn).toMatch(/action === 'create_assistant'[\s\S]*410/);
    expect(fn).not.toMatch(/assistant_account_finalize/);
    expect(fn).toMatch(/password_reset_finalize/);
  });
  it('migration revokes client password writes and direct staff inserts', () => {
    expect(migration).toMatch(/revoke insert\(password\), update\(password\) on public\.profiles from authenticated/);
    expect(migration).toMatch(/drop policy if exists staff_profile_insert on public\.profiles/);
    expect(migration).toMatch(/grant execute on function public\.assistant_account_finalize[\s\S]*to service_role/);
    expect(migration).toMatch(/grant execute on function public\.password_reset_finalize[\s\S]*to service_role/);
  });
});

describe('role guard decision (server profile only)', () => {
  it('allows only the exact approved role, for every role pair', () => {
    for (const expected of ALL_ROLES) {
      for (const server of ALL_ROLES) {
        const decision = resolveRoleGuard({ expectedRole: expected, serverRole: server, serverStatus: 'approved' });
        if (server === expected) {
          expect(decision.allowed, `${server} -> ${expected}`).toBe(true);
        } else {
          expect(decision.allowed, `${server} -> ${expected}`).toBe(false);
          expect(decision.redirectTo).toBe(roleHome(server));
          expect(decision.message).toMatch(/own dashboard/);
        }
      }
    }
  });
  it('pending/rejected/suspended and missing profiles go to sign-in', () => {
    for (const status of ['pending', 'rejected', 'suspended', null, undefined]) {
      const decision = resolveRoleGuard({ expectedRole: UserRole.DOCTOR, serverRole: 'DOCTOR', serverStatus: status });
      expect(decision.allowed).toBe(false);
      expect(decision.redirectTo).toBe('/login');
    }
    expect(resolveRoleGuard({ expectedRole: UserRole.PATIENT }).redirectTo).toBe('/login');
  });
  it('client role state has no setter to escalate with', () => {
    const auth = read('AuthContext.tsx');
    expect(auth).not.toMatch(/setUserRole: \(/);
    expect(auth).toMatch(/const userRole = \(profile\?\.role/);
    for (const file of ['components/auth/LoginModal.tsx', 'views/doctor/DoctorProfileEditor.tsx']) {
      expect(read(file), file).not.toMatch(/setUserRole|setProfile\(/);
    }
  });
  it('ProtectedRoute actually calls useRoleGuard and App wires every role', () => {
    expect(read('components/auth/ProtectedRoute.tsx')).toMatch(/useRoleGuard\(expectedRole\)/);
    const app = read('App.tsx');
    for (const role of ['PATIENT', 'DOCTOR', 'ASSISTANT', 'HOSPITAL_ADMIN', 'BRANCH_MANAGER', 'SUPER_ADMIN']) {
      expect(app, role).toMatch(new RegExp(`ProtectedRoute expectedRole=\\{UserRole\\.${role}\\} onRedirect=`));
    }
  });
});

describe('route redirects stay role-scoped', () => {
  it('wrong-role paths redirect to the viewer own dashboard', () => {
    expect(routeRedirect('/admin/dashboard', 'PATIENT')).toBe('/patient/home');
    expect(routeRedirect('/doctor/dashboard', 'ASSISTANT')).toBe('/assistant/dashboard');
    expect(routeRedirect('/hospital-admin/dashboard', 'BRANCH_MANAGER')).toBe('/branch-manager/dashboard');
    expect(routeRedirect('/branch-manager/dashboard', 'HOSPITAL_ADMIN')).toBe('/hospital-admin/dashboard');
    expect(routeRedirect('/patient/appointments', 'DOCTOR')).toBe('/doctor/dashboard');
    expect(routeRedirect('/assistant/queue', 'SUPER_ADMIN')).toBe('/admin/dashboard');
  });
  it('own-role and public paths are not redirected', () => {
    expect(routeRedirect('/doctor/dashboard', 'DOCTOR')).toBeNull();
    expect(routeRedirect('/patient/appointments', 'PATIENT')).toBeNull();
    expect(routeRedirect('/patient/home', undefined)).toBeNull();
    expect(routeRedirect('/hospitals', 'PATIENT')).toBeNull();
  });
  it('unauthenticated role paths go to the right login', () => {
    expect(routeRedirect('/doctor/dashboard', undefined)).toBe('/doctor/login');
    expect(routeRedirect('/admin/dashboard', undefined)).toBe('/admin/login');
    expect(routeRedirect('/patient/appointments', undefined)).toBe('/login');
  });
});
