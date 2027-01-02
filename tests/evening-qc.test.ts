import {describe,it,expect} from 'vitest';
import {chamberSlots,sessionBookingCapacity,slotHasPassed,validPatientPhone,walkInHours} from '../utils/booking';
import {appointmentsForSession} from '../utils/appointments';
import {groupMedicineAlerts} from '../utils/medicineGroups';
import type {PracticeChamber} from '../storage';
import type {Appointment,MedicineAlert} from '../types';
describe('evening QC regressions',()=>{
 it('excludes elapsed Dhaka slots during a session, including the start-time boundary',()=>{
  const chamber={dailyBookingLimit:16,consultationDurationMinutes:15,schedule:[{day:2,startTime:'17:00',endTime:'21:00',dailyLimit:16}]} as PracticeChamber;
  const slots=chamberSlots(chamber,'2026-12-15',Date.parse('2026-12-15T17:15:00+06:00'));
  expect(slots.filter(s=>s.elapsed).map(s=>s.serial)).toEqual([1,2]);expect(slots.find(s=>!s.elapsed)?.time).toBe('17:30');
  expect(chamberSlots(chamber,'2026-12-15',Date.parse('2026-12-15T22:00:00+06:00')).every(s=>s.elapsed)).toBe(true);
  expect(slotHasPassed('2026-12-16','17:00',Date.parse('2026-12-15T22:00:00+06:00'))).toBe(false);
 });
 it('treats overnight sessions as bookable past midnight',()=>{
  const chamber={dailyBookingLimit:10,consultationDurationMinutes:60,schedule:[{day:2,startTime:'20:00',endTime:'02:00',dailyLimit:10}]} as PracticeChamber;
  const slots=chamberSlots(chamber,'2026-12-15',Date.parse('2026-12-15T12:00:00+06:00'));
  expect(slots.map(s=>s.time)).toEqual(['20:00','21:00','22:00','23:00','00:00','01:00']);
  expect(sessionBookingCapacity(chamber,'2026-12-15')).toBe(6);
  expect(walkInHours(chamber,'2026-12-15',Date.parse('2026-12-15T23:00:00+06:00')).open).toBe(true);
  expect(walkInHours(chamber,'2026-12-16',Date.parse('2026-12-16T01:00:00+06:00')).open).toBe(true);
  expect(walkInHours(chamber,'2026-12-15',Date.parse('2026-12-15T12:00:00+06:00')).open).toBe(false);
 });
 it('validates domestic and international Bangladesh mobile formats',()=>{
  expect(validPatientPhone('01300000000')).toBe(true);expect(validPatientPhone('+880 1300-000000')).toBe(true);expect(validPatientPhone('123')).toBe(false);
 });
 it('attributes future cancellations to their appointment date rather than today',()=>{
  const rows=[{id:'today',doctorId:'d',hospitalId:'c',date:'2026-12-15',status:'completed'},{id:'future',doctorId:'d',hospitalId:'c',date:'2026-12-17',status:'cancelled'},{id:'other-chamber',doctorId:'d',hospitalId:'other',date:'2026-12-15',status:'waiting'}] as Appointment[];
  expect(appointmentsForSession(rows,'d','c','2026-12-15').map(a=>a.id)).toEqual(['today']);
 });
 it('groups identical medicine reminders and preserves distinct instructions and source IDs',()=>{
  const a={id:'a',patientId:'p',doctorId:'d',medicineName:'QA',dosage:'1+0+0',startDate:'2026-12-17',durationDays:2,beforeAfterMeal:'after',completed:false} as MedicineAlert;
  const grouped=groupMedicineAlerts([a,{...a,id:'b'},{...a,id:'c',dosage:'0+0+1'}]);
  expect(grouped).toHaveLength(2);expect(grouped[0].sourceIds).toEqual(['a','b']);expect(grouped[1].sourceIds).toEqual(['c']);
 });
});
