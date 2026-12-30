import {describe,it,expect} from 'vitest';
import {clinicDate,effectiveStatus,isLiveAppointment,queueEstimate,doctorDisplayName,consultationMinutes} from '../utils/appointments';
import {routeRedirect,isDoctorProfilePath,normalizePath} from '../utils/routes';
import type {Appointment} from '../types';
const now=new Date('2026-12-14T14:09:00Z');
const app=(props:Partial<Appointment>={}):Appointment=>({id:'mine',patientId:'patient',patientName:'QA',patientPhone:'',doctorId:'doctor',doctorName:'QA Doctor',hospitalId:'chamber',date:'2026-12-14',time:'17:00 - 21:00',status:'waiting',serialNumber:9,cancelledAt:null,completedAt:null,arrivalTime:null,consultationStartTime:null,consultationEndTime:null,...props});
describe('queue lifecycle and time',()=>{
 it.each(['completed','cancelled','expired','no_show'] as const)('excludes %s appointments',status=>{
  expect(isLiveAppointment(app({status}),'2026-12-14')).toBe(false);
  expect(queueEstimate({appointment:app({status}),queue:[],now})).toBeNull();
 });
 it('uses Bangladesh date at UTC midnight boundaries',()=>expect(clinicDate(new Date('2026-12-13T18:15:00Z'))).toBe('2026-12-14'));
 it('expires past waiting records without relabelling completed records',()=>{
  expect(effectiveStatus('waiting','2026-12-13','2026-12-14')).toBe('expired');
  expect(effectiveStatus('completed','2026-12-13','2026-12-14')).toBe('completed');
 });
 it('counts actual patients, not gaps or cancelled serial numbers',()=>{
  const mine=app(); const queue=[mine,app({id:'cancelled',serialNumber:1,status:'cancelled'}),app({id:'done',serialNumber:4,status:'completed'}),app({id:'ahead',serialNumber:7})];
  const eta=queueEstimate({appointment:mine,queue,now,duration:15})!;
  expect(eta.patientsAhead).toBe(1);expect(eta.waitTimeMinutes).toBe(15);
  expect(eta.estimatedTime.getTime()).toBe(now.getTime()+15*60000);
 });
 it('excludes the consulting patient and includes only the remaining break',()=>{
  const mine=app();const queue=[mine,app({id:'serving',serialNumber:5,status:'consulting',consultationStartTime:now.getTime()-5*60000})];
  const eta=queueEstimate({appointment:mine,queue,now,duration:15,paused:true,delayMinutes:15,delayStartedAt:new Date(now.getTime()-10*60000).toISOString()})!;
  expect(eta.patientsAhead).toBe(0);expect(eta.waitTimeMinutes).toBe(5);
 });
 it('never presents a past start or negative wait',()=>{
  const mine=app();const eta=queueEstimate({appointment:mine,queue:[mine],now})!;
  expect(eta.estimatedTime.getTime()).toBe(now.getTime());expect(eta.waitTimeMinutes).toBe(0);
 });
 it('does not include people from a different chamber',()=>{
  const mine=app();expect(queueEstimate({appointment:mine,queue:[mine,app({id:'other',hospitalId:'elsewhere',serialNumber:1})],now})!.patientsAhead).toBe(0);
 });
 it('normalizes doctor titles and consultation duration',()=>{
  expect(doctorDisplayName('Dr. Dr. Example')).toBe('Dr. Example');
  expect(consultationMinutes(0)).toBe(15);expect(consultationMinutes(12)).toBe(12);
 });
});
describe('role routing',()=>{
 it('accepts static hosting trailing slashes',()=>{expect(normalizePath('/patient/doctors/')).toBe('/patient/doctors');expect(routeRedirect('/patient/doctors/')).toBeNull();expect(normalizePath('/')).toBe('/');});
 it('never mistakes dashboard names for public doctor IDs',()=>{
  expect(isDoctorProfilePath('/doctor/dashboard')).toBe(false);
  expect(routeRedirect('/doctor/dashboard','PATIENT')).toBe('/patient/home');
 });
 it('keeps URL and authenticated panel consistent',()=>{
  expect(routeRedirect('/patient/doctors','DOCTOR')).toBe('/doctor/dashboard');
  expect(routeRedirect('/doctor-login','DOCTOR')).toBe('/doctor/dashboard');
  expect(routeRedirect('/patient/appointments')).toBe('/login');
 });
 it.each([['/admin','SUPER_ADMIN'],['/doctor','DOCTOR'],['/branch-manager','BRANCH_MANAGER'],['/hospital-admin','HOSPITAL_ADMIN']])('routes signed-out %s dashboard visitors to their own sign-in', (prefix,role)=>{
  expect(routeRedirect(prefix+'/dashboard')).toBe(prefix+'/login');
  expect(routeRedirect(prefix+'/login/')).toBeNull();
  expect(routeRedirect(prefix+'/login',role)).toBe(prefix+'/dashboard');
  expect(routeRedirect(prefix+'/dashboard','PATIENT')).toBe('/patient/home');
 });
 it('allows public doctor UUIDs and public search',()=>{
  expect(routeRedirect('/doctor/10000000-0000-0000-0000-000000000003','PATIENT')).toBeNull();
  expect(routeRedirect('/patient/doctors')).toBeNull();
 });
});
