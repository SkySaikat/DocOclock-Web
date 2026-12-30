import {UserRole} from '../types';
export const normalizePath=(path:string)=>(path.replace(/\/+$/, '') || '/');
const homes: Record<string, string> = { PATIENT: '/patient/home', DOCTOR: '/doctor/dashboard', ASSISTANT: '/assistant/dashboard', SUPER_ADMIN: '/admin/dashboard', HOSPITAL_ADMIN: '/hospital-admin/dashboard', BRANCH_MANAGER: '/branch-manager/dashboard' };
export const roleHome = (role?: string) => role ? homes[role] || '/' : '/';
export const isDoctorProfilePath = (path: string) => /^\/doctor\/[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(path);
export const adminPortals = [
  {path:'/hospital-admin/login', role:UserRole.HOSPITAL_ADMIN, title:'Hospital admin'},
  {path:'/branch-manager/login', role:UserRole.BRANCH_MANAGER, title:'Branch manager'},
  {path:'/admin/login', role:UserRole.SUPER_ADMIN, title:'Super admin'},
];
export function routeRedirect(path: string, role?: string): string | null {
  path=normalizePath(path);
  if (path === '/doctor-login') return role ? roleHome(role) : '/doctor/login';
  if (['/doctor/login','/admin-login','/login'].includes(path) || adminPortals.some(p=>p.path===path)) return role ? roleHome(role) : null;
  if (isDoctorProfilePath(path)) return null;
  let required: string | undefined;
  if (path.startsWith('/doctor/')) required = 'DOCTOR';
  else if (path.startsWith('/assistant/')) required = 'ASSISTANT';
  else if (path.startsWith('/admin/')) required = 'SUPER_ADMIN';
  else if (path.startsWith('/hospital-admin/')) required = 'HOSPITAL_ADMIN';
  else if (path.startsWith('/branch-manager/')) required = 'BRANCH_MANAGER';
  else if (path === '/live-serial' || (path.startsWith('/patient/') && !['/patient/doctors', '/patient/home', '/patient/profile'].includes(path))) required = 'PATIENT';
  if (required && required !== role) return role ? roleHome(role) : required === 'DOCTOR' ? '/doctor/login' : adminPortals.find(p=>p.role===required)?.path || '/login';
  if (role && role !== 'PATIENT' && path.startsWith('/patient/')) return roleHome(role);
  return null;
}
