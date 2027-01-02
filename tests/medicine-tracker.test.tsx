// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { clinicDate } from '../utils/appointments';

const state = vi.hoisted(() => ({ dosage: '1+0+1', taken: [false, false, false] }));
vi.mock('../storage', () => ({
  PatientStorage: { get: () => ({ id: 'p1', name: 'QA Patient' }) },
  fetchDoctors: async () => [],
  fetchMedicineCatalog: async () => [],
  saveUserMedicine: vi.fn(),
  toggleMedicineAlert: (_id: string, done: boolean, slot: number) => { state.taken[slot] = done; },
  fetchMedicineAlerts: async () => [{
    id: 'rx-med-0', patientId: 'p1', doctorId: 'd1', medicineName: 'Napa', dosage: state.dosage,
    startDate: clinicDate(), durationDays: 5, beforeAfterMeal: 'after', completed: false, completedSlots: [...state.taken],
  }],
}));
vi.mock('../components/doctor/queue/QueueClock', () => ({ QueueClock: () => null }));
import { MedicineTracker } from '../views/patient/MedicineTracker';

const open = async (hour: number) => {
  vi.setSystemTime(new Date(2027, 0, 5, hour));
  const view = render(<MedicineTracker />);
  await act(async () => {});
  return within(view.getByRole('region', { name: 'What to take now' }));
};
beforeEach(() => { vi.useFakeTimers(); state.dosage = '1+0+1'; state.taken = [false, false, false]; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('does not ask again for a dose just taken, then offers the night dose at night', async () => {
  const card = await open(9);
  expect(card.getByText(/1 pill Now \| Morning/)).toBeTruthy();
  await act(async () => { fireEvent.click(card.getByText('Mark As Taken')); });
  expect(state.taken).toEqual([true, false, false]);
  expect(document.body.textContent).toContain('All Set for Now!');
  expect(document.body.textContent).not.toContain('Mark As Taken');

  // The page is left open until the evening.
  vi.setSystemTime(new Date(2027, 0, 5, 20));
  await act(async () => { vi.advanceTimersByTime(30000); });
  expect(document.body.textContent).toMatch(/1 pill Now \| Night/);
});

it('a night-only medicine is not offered in the morning', async () => {
  state.dosage = '0+0+1';
  const card = await open(9);
  expect(card.getByText('All Set for Now!')).toBeTruthy();
});
