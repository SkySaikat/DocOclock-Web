// @vitest-environment jsdom
import React from 'react';
import {afterEach,describe,it,expect,vi} from 'vitest';
import {render,fireEvent,act,cleanup} from '@testing-library/react';
import {LiveQueuePreview} from '../components/landing/LiveQueuePreview';
const mocks=vi.hoisted(()=>({doctors:[{id:'doctor',name:'Dr. Local Test',specialty:'Neurology',experienceYears:5,chambers:[],rating:0}]}));
vi.mock('../storage',()=>({fetchDoctors:vi.fn(async()=>mocks.doctors),getCachedDoctors:()=>mocks.doctors}));
vi.mock('../components/ui/DoctorCard',()=>({DoctorCard:({doctor}:any)=><p>{doctor.name}</p>}));
import {DoctorSearchView} from '../views/patient/DoctorSearchView';
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals();window.history.replaceState({},'','/');});
const motion=(reduced=false)=>vi.stubGlobal('matchMedia',()=>({matches:reduced,addEventListener:vi.fn(),removeEventListener:vi.fn()}));
describe('homepage queue preview',()=>{
 it('advances the queue while keeping the patient serial fixed, and can pause',()=>{
  motion();vi.useFakeTimers();const view=render(<LiveQueuePreview/>);
  expect(view.getByText('Booking confirmed')).toBeTruthy();
  act(()=>vi.advanceTimersByTime(4500));expect(view.getByText('Your queue is moving')).toBeTruthy();expect(view.getByText('07')).toBeTruthy();
  fireEvent.click(view.getByRole('button',{name:'Pause queue preview'}));act(()=>vi.advanceTimersByTime(9000));expect(view.getByText('Your queue is moving')).toBeTruthy();
  fireEvent.click(view.getByRole('button',{name:'Next'}));expect(view.getByText('You’re next')).toBeTruthy();
 });
 it('does not auto-animate with reduced motion',()=>{
  motion(true);vi.useFakeTimers();const view=render(<LiveQueuePreview/>);act(()=>vi.advanceTimersByTime(18000));expect(view.getByText('Booking confirmed')).toBeTruthy();
 });
});
it('shows doctors immediately with categories collapsed, preserving filters in the URL',async()=>{
 window.history.replaceState({},'','/patient/doctors?filter=dept:7');
 Element.prototype.scrollIntoView=vi.fn();
 const view=render(<DoctorSearchView onNavigate={vi.fn()} onSelectDoctor={vi.fn()}/>);
 await act(async()=>{});
 const toggle=view.getByRole('button',{name:/Departments & symptoms/});expect(toggle.getAttribute('aria-expanded')).toBe('false');expect(view.queryByRole('tabpanel')).toBeNull();
 fireEvent.click(view.getByRole('button',{name:'Reset filters'}));expect(view.getByText('Dr. Local Test')).toBeTruthy();expect(window.location.search).toBe('');
 fireEvent.click(toggle);expect(view.getByRole('tabpanel')).toBeTruthy();expect(toggle.getAttribute('aria-expanded')).toBe('true');
 fireEvent.click(view.getByRole('tab',{name:'symptoms'}));expect(view.getByRole('tab',{name:'symptoms'}).getAttribute('aria-selected')).toBe('true');
});

import {sessionBookingCapacity} from '../utils/booking';
it('checks session capacity without asking the patient to pick a time',()=>{expect(sessionBookingCapacity({dailyBookingLimit:20,consultationDurationMinutes:15,schedule:[{day:0,startTime:'17:00',endTime:'18:00',dailyLimit:10}]} as any,'2026-12-27')).toBe(4);});
