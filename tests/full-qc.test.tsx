// @vitest-environment jsdom
import React from 'react';
import {describe,it,expect,vi} from 'vitest';
import {render,fireEvent} from '@testing-library/react';
import {effectiveStatus} from '../utils/appointments';
import {walkInHours} from '../utils/booking';
import {dateSearchText} from '../utils/date';
import {medicineDaysLeft,groupMedicineAlerts} from '../utils/medicineGroups';
import {BookingDatePicker} from '../components/ui/BookingDatePicker';
import type {PracticeChamber} from '../storage';
import type {MedicineAlert} from '../types';
describe('full audit lifecycle regressions',()=>{
 it('expires waiting and late at the saved session deadline, never an active consultation',()=>{
  const end='2026-12-20T21:30:00+06:00';
  expect(effectiveStatus('waiting','2026-12-20','2026-12-20',end,Date.parse(end)-1)).toBe('waiting');
  expect(effectiveStatus('waiting','2026-12-20','2026-12-20',end,Date.parse(end))).toBe('expired');
  expect(effectiveStatus('late','2026-12-20','2026-12-20',end,Date.parse(end))).toBe('expired');
  expect(effectiveStatus('consulting','2026-12-20','2026-12-20',end,Date.parse(end))).toBe('consulting');
 });
 it('enforces inclusive opening and exclusive closing for walk-ins, without using the expiry grace',()=>{
  const chamber={schedule:[{day:0,startTime:'17:00',endTime:'21:00'}]} as PracticeChamber;
  const open=(time:string)=>walkInHours(chamber,'2026-12-20',Date.parse(`2026-12-20T${time}+06:00`)).open;
  expect(open('16:59:59')).toBe(false);expect(open('17:00:00')).toBe(true);expect(open('21:00:00')).toBe(false);expect(open('21:01:00')).toBe(false);
  expect(walkInHours(chamber,'2026-12-21').open).toBe(false);
 });
 it('counts down medicine calendar days and excludes future/ended courses',()=>{
  expect(medicineDaysLeft('2026-12-17',7,'2026-12-19')).toBe(5);
  expect(medicineDaysLeft('2026-12-17',7,'2026-12-23')).toBe(1);
  expect(medicineDaysLeft('2026-12-17',7,'2026-12-24')).toBe(0);
  expect(medicineDaysLeft('2026-12-21',7,'2026-12-20')).toBe(0);
 });
 it('deduplicates formatting differences, while keeping different courses and doses separate',()=>{
  const a={id:'a',patientId:'p',doctorId:'d',medicineName:' QA  tablet ',dosage:'1 + 0 + 1',startDate:'2026-12-17',durationDays:7,beforeAfterMeal:'after',completed:false} as MedicineAlert;
  const grouped=groupMedicineAlerts([a,{...a,id:'b',medicineName:'qa tablet',dosage:'1+0+1'},{...a,id:'c',dosage:'1+1+1'},{...a,id:'d',startDate:'2026-12-18'}]);
  expect(grouped.map(a=>a.sourceIds)).toEqual([['a','b'],['c'],['d']]);
 });
 it('matches both displayed and numeric Bangladesh date searches',()=>{
  expect(dateSearchText('2026-12-20')).toContain('20 dec 2026');expect(dateSearchText('2026-12-20')).toContain('20/12/2026');
 });
 it('lets users pick an unambiguous day/month/year and clamps invalid month days',()=>{
  const change=vi.fn();const view=render(<BookingDatePicker value="2027-01-31" min="2026-12-20" onChange={change}/>);
  fireEvent.change(view.getByLabelText('Month'),{target:{value:'2'}});expect(change).toHaveBeenCalledWith('2027-02-28');
  expect(view.getByText('31 Jan 2027 · Bangladesh time')).toBeTruthy();view.unmount();
 });
});
