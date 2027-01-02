// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const rx = vi.hoisted(() => ({ dosage: '1+0+1', start: '2027-01-05' }));
// Real storage.ts, so the saved "taken" keys are exercised too.
vi.mock('../supabase', () => ({
  supabase: {
    from: (table: string) => {
      const data = table === 'prescriptions'
        ? [{ id: 'rx1', patient_id: 'p1', doctor_id: 'd1', date: rx.start, created_at: rx.start, medicines: [
            { name: 'Napa', dosage: rx.dosage, duration_days: 5, before_after_meal: 'after', start_date: rx.start }] }]
        : [];
      const chain: any = new Proxy({}, { get: (_t, key) => key === 'then' ? (resolve: any) => resolve({ data, error: null }) : () => chain });
      return chain;
    },
  },
}));
vi.mock('../storage', async original => ({
  ...(await original<typeof import('../storage')>()),
  PatientStorage: { get: () => ({ id: 'p1', name: 'QA Patient' }) },
  fetchDoctors: async () => [],
  fetchMedicineCatalog: async () => [],
}));
vi.mock('../components/doctor/queue/QueueClock', () => ({ QueueClock: () => null }));
import { MedicineTracker } from '../views/patient/MedicineTracker';

const at = (day: number, hour: number, minute = 0) => vi.setSystemTime(new Date(2027, 0, day, hour, minute));
const later = async (day: number, hour: number, minute = 0) => {
  at(day, hour, minute);
  await act(async () => { await vi.advanceTimersByTimeAsync(30000); });
};
const open = async () => { render(<MedicineTracker />); await act(async () => {}); };
const take = () => act(async () => { fireEvent.click(screen.getByText('Mark As Taken')); });

beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); rx.dosage = '1+0+1'; rx.start = '2027-01-05'; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('does not ask again for a dose just taken, then offers the night dose at night', async () => {
  at(5, 9);
  await open();
  expect(screen.getByText(/1 pill Now \| Morning/)).toBeTruthy();
  await take();
  expect(screen.getByText('All Set for Now!')).toBeTruthy();
  await later(5, 20); // page left open
  expect(screen.getByText(/1 pill Now \| Night/)).toBeTruthy();
});

it('a night dose stays taken after midnight and is due again the next evening', async () => {
  rx.dosage = '0+0+1';
  at(5, 9);
  await open();
  expect(screen.getByText('All Set for Now!')).toBeTruthy(); // night-only: not offered in the morning
  await later(5, 23);
  await take();
  await later(6, 0, 10);
  expect(screen.getByText('All Set for Now!')).toBeTruthy();
  await later(6, 20);
  expect(screen.getByText(/1 pill Now \| Night/)).toBeTruthy();
});
