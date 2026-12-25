import {describe,it,expect} from 'vitest';
import {scheduleDay,hourLabel} from '../utils/date';
import {queueEstimate,queueOrder} from '../utils/appointments';
import {notificationText,notificationTime} from '../utils/notifications';
import type {Appointment} from '../types';
const appointment=(id:string,serialNumber:number,bookingSlotNumber:number,time:string)=>({id,serialNumber,bookingSlotNumber,time,date:'2026-12-15',doctorId:'d',hospitalId:'c',status:'waiting'} as Appointment);
describe('retest regressions',()=>{
 it('maps numeric and named weekdays without silently treating weekdays as Sunday',()=>{
  expect(scheduleDay('2')).toBe(2);expect(scheduleDay('Tuesday')).toBe(2);expect(scheduleDay('tue')).toBe(2);expect(scheduleDay('bad')).toBe(-1);
 });
 it('formats both stored 24-hour and display 12-hour times',()=>{
  expect(hourLabel('17:00 - 20:00')).toBe('5 PM');expect(hourLabel('5:00 PM')).toBe('5 PM');expect(hourLabel('00:00')).toBe('12 AM');
 });
 it('uses explicit queue position independently of stable serial IDs and capacity slots',()=>{
  const first={...appointment('first',5,1,'17:00'),queuePosition:1},second={...appointment('second',2,2,'17:15'),queuePosition:2};
  expect([second,first].sort(queueOrder)[0].id).toBe('first');
  const estimate=queueEstimate({appointment:second,queue:[second,first],now:new Date('2026-12-15T16:00:00+06:00'),duration:15})!;
  expect(estimate.patientsAhead).toBe(1);expect(estimate.estimatedTime.toISOString()).toBe('2026-12-15T10:15:00.000Z');
  expect(queueEstimate({appointment:first,queue:[first],now:new Date('2026-12-15T16:00:00+06:00')})!.estimatedTime.toISOString()).toBe('2026-12-15T10:00:00.000Z');
  expect(queueEstimate({appointment:first,queue:[],now:new Date('2026-12-15T16:00:00+06:00')})!.estimatedTime.toISOString()).toBe('2026-12-15T10:00:00.000Z');
 });
 it('normalizes historic titles and uses Dhaka calendar days for yesterday',()=>{
  expect(notificationText('Booked with Dr. Dr. Test')).toBe('Booked with Dr. Test');
  expect(notificationTime('2026-12-14T23:00:00+06:00',new Date('2026-12-15T02:00:00+06:00'))).toBe('Yesterday');
  expect(notificationTime('2026-12-16T12:00:00+06:00',new Date('2026-12-15T02:00:00+06:00'))).not.toBe('Just now');
 });
});
