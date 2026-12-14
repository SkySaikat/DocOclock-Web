export const normalizePath=(path:string)=>(path.replace(/\/+$/, '') || '/');
const homes: Record<string, string> = { PATIENT: '/patient/home', DOCTOR: '/doctor/dashboard', ASSISTANT: '/assistant/dashboard', SUPER_ADMIN: '/admin/dashboard', HOSPITAL_ADMIN: '/hospital-admin/dashboard', BRANCH_MANAGER: '/branch-manager/dashboard' };
export const roleHome = (role?: string) => role ? homes[role] || '/' : '/';
export const isDoctorProfilePath = (path: string) => /^\/doctor\/[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(path);
export function routeRedirect(path: string, role?: string): string | null {
  path=normalizePath(path);
  if (isDoctorProfilePath(path)) return null;
  let required: string | undefined;
  if (path.startsWith('/doctor/')) required = 'DOCTOR';
  else if (path.startsWith('/assistant/')) required = 'ASSISTANT';
  else if (path.startsWith('/admin/')) required = 'SUPER_ADMIN';
  else if (path.startsWith('/hospital-admin/')) required = 'HOSPITAL_ADMIN';
  else if (path.startsWith('/branch-manager/')) required = 'BRANCH_MANAGER';
  else if (path === '/live-serial' || (path.startsWith('/patient/') && !['/patient/doctors', '/patient/home', '/patient/profile'].includes(path))) required = 'PATIENT';
  if (required && required !== role) return role ? roleHome(role) : required === 'DOCTOR' ? '/doctor-login' : '/login';
  if (role && ['/doctor-login', '/admin-login', '/login'].includes(path)) return roleHome(role);
  if (role && role !== 'PATIENT' && path.startsWith('/patient/')) return roleHome(role);
  return null;
}
