// @vitest-environment jsdom
import React from 'react';
import {afterEach,describe,it,expect,vi} from 'vitest';
import {render,fireEvent,act,cleanup} from '@testing-library/react';
import {LiveQueuePreview} from '../components/landing/LiveQueuePreview';
import {SerialPreview} from '../components/landing/SerialPreview';
const mocks=vi.hoisted(()=>({doctors:[{id:'doctor',name:'Dr. Local Test',specialty:'Neurology',experienceYears:5,chambers:[],rating:0}]}));
vi.mock('../storage',()=>({fetchDoctors:vi.fn(async()=>mocks.doctors),getCachedDoctors:()=>mocks.doctors}));
vi.mock('../components/ui/DoctorCard',()=>({DoctorCard:({doctor}:any)=><p>{doctor.name}</p>}));
import {DoctorPanelMock} from '../views/patient/Home';
vi.mock('../supabase',()=>({supabase:{}}));
import {DoctorSearchView} from '../views/patient/DoctorSearchView';
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals();window.history.replaceState({},'','/');});
const motion=(reduced=false)=>vi.stubGlobal('matchMedia',()=>({matches:reduced,addEventListener:vi.fn(),removeEventListener:vi.fn()}));
describe('homepage queue preview',()=>{
 it('plays the booking walkthrough and lets a visitor take over',()=>{
  motion();vi.useFakeTimers();const view=render(<LiveQueuePreview/>);
  expect(view.getByRole('heading',{name:'Find your doctor'})).toBeTruthy();
  act(()=>vi.advanceTimersByTime(4500));
  expect(view.getByRole('heading',{name:'Review your visit'})).toBeTruthy();
  fireEvent.click(view.getByRole('button',{name:'Choose patient'}));
  fireEvent.click(view.getByRole('button',{name:'Confirm booking'}));
  act(()=>vi.advanceTimersByTime(9000));
  expect(view.getByRole('heading',{name:'Booking confirmed'})).toBeTruthy();
  fireEvent.click(view.getByRole('button',{name:'Track my serial'}));
  expect(view.getByText('#04')).toBeTruthy();
  for(const title of ['Queue update','You’re next','It’s your turn']) {
   fireEvent.click(view.getByRole('button',{name:'Next update'}));
   expect(view.getByRole('heading',{name:title})).toBeTruthy();
  }
  fireEvent.click(view.getByRole('button',{name:'Play booking demo'}));
  act(()=>vi.advanceTimersByTime(4500));
  expect(view.getByRole('heading',{name:'Find your doctor'})).toBeTruthy();
 });
 it('offers manual steps with reduced motion',()=>{
  motion(true);vi.useFakeTimers();const view=render(<LiveQueuePreview/>);
  act(()=>vi.advanceTimersByTime(18000));
  expect(view.getByRole('heading',{name:'Find your doctor'})).toBeTruthy();
  fireEvent.click(view.getByRole('button',{name:'Book appointment'}));
  expect(view.getByRole('heading',{name:'Review your visit'})).toBeTruthy();
 });
});
it('switches doctor preview tabs by pointer and keyboard',()=>{
 const view=render(<DoctorPanelMock/>);
 fireEvent.click(view.getByRole('tab',{name:'Queue'}));
 expect(view.getByRole('tabpanel',{name:'Queue'}).textContent).toContain('Up next');
 fireEvent.click(view.getByRole('button',{name:'Call next serial'}));
 expect(view.getByText('#16')).toBeTruthy();
 fireEvent.keyDown(view.getByRole('tab',{name:'Queue'}),{key:'ArrowRight'});
 expect(view.getByRole('tabpanel',{name:'Appointments'}).textContent).toContain('4:45 PM');
 expect(document.activeElement).toBe(view.getByRole('tab',{name:'Appointments'}));
 fireEvent.click(view.getByRole('button',{name:'Tomorrow'}));
 expect(view.getByText('9:00 AM')).toBeTruthy();
 expect(view.queryByText('4:45 PM')).toBeNull();
 fireEvent.click(view.getByRole('tab',{name:'Overview'}));
 expect(view.getByText('Welcome, Dr. Rahman')).toBeTruthy();
});
it('keeps the patient serial fixed while the sample queue advances',()=>{
 motion(true);
 vi.useFakeTimers();
 const view=render(<SerialPreview active/>);
 act(()=>vi.advanceTimersByTime(16000));
 expect(view.getByText('Calling #04 · 2 waiting ahead')).toBeTruthy();
 for(const label of ['Calling #05 · 1 waiting ahead','Calling #06 · You’re next','Calling #07 · It’s your turn']){
  fireEvent.click(view.getByRole('button',{name:'Advance sample queue'}));
  expect(view.getByText(label)).toBeTruthy();
  expect(view.getByText('Sample queue · Your serial #07')).toBeTruthy();
 }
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
