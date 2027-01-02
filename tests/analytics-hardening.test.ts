import { describe, it, expect } from 'vitest';
import { appointmentAnalytics } from '../utils/analytics';
import type { Appointment } from '../types';

const visit = (patch: Partial<Appointment> = {}): Appointment => ({
  id: '1',
  patientId: 'patient-1',
  patientName: 'QA Patient',
  patientPhone: '',
  doctorId: 'doctor-1',
  doctorName: 'QA Doctor',
  hospitalId: 'chamber-1',
  fee: 500,
  paymentStatus: 'unpaid',
  date: '2026-12-24',
  time: '17:00',
  status: 'completed',
  serialNumber: 1,
  bookingSource: 'online',
  cancelledAt: null,
  completedAt: null,
  arrivalTime: null,
  consultationStartTime: null,
  consultationEndTime: null,
  ...patch,
});

describe('booking-source categorisation', () => {
  it('counts a phone booking once, as phone, even though its patient ID is a walk-in ID', () => {
    // Phone bookings go through the manual registry and get synthetic
    // `walk-in-…` patient IDs; bookingSource must win over the ID prefix.
    const stats = appointmentAnalytics([
      visit({ id: 'phone-1', bookingSource: 'phone', patientId: 'walk-in-abc' }),
    ]);
    expect(stats.phone).toBe(1);
    expect(stats.walkIn).toBe(0);
    expect(stats.online).toBe(0);
  });

  it('keeps online / phone / walk-in mutually exclusive and summing to the visit total', () => {
    const rows = [
      visit({ id: 'on-1', bookingSource: 'online', patientId: 'patient-1' }),
      visit({ id: 'on-2', bookingSource: 'online', patientId: 'patient-2' }),
      visit({ id: 'ph-1', bookingSource: 'phone', patientId: 'walk-in-1' }),
      visit({ id: 'ph-2', bookingSource: 'phone', patientId: 'walk-in-2' }),
      visit({ id: 'wi-1', bookingSource: 'walk_in', patientId: 'walk-in-3' }),
      // Legacy rows without bookingSource: ID prefix is the only signal.
      visit({ id: 'legacy-wi', bookingSource: undefined, patientId: 'walk-in-4' }),
      visit({ id: 'legacy-on', bookingSource: undefined, patientId: 'patient-3' }),
    ];
    const stats = appointmentAnalytics(rows);
    expect(stats.online).toBe(3);
    expect(stats.phone).toBe(2);
    expect(stats.walkIn).toBe(2);
    expect(stats.online + stats.phone + stats.walkIn).toBe(rows.length);
  });

  it('excludes unconfirmed holds and rescheduled rows from every category', () => {
    const stats = appointmentAnalytics([
      visit({ id: 'hold', bookingSource: 'phone', patientId: 'walk-in-1', paymentPending: true, status: 'waiting' }),
      visit({ id: 'moved', bookingSource: 'walk_in', patientId: 'walk-in-2', status: 'cancelled', cancelledBy: 'rescheduled' }),
      visit({ id: 'real', bookingSource: 'online' }),
    ]);
    expect(stats.online + stats.phone + stats.walkIn).toBe(1);
    expect(stats.online).toBe(1);
  });
});

describe('collected / uncollected money', () => {
  it('counts only completed paid fees as collected', () => {
    const stats = appointmentAnalytics([
      visit({ id: 'done-paid', status: 'completed', paymentStatus: 'paid', fee: 800 }),
      visit({ id: 'cancelled-paid', status: 'cancelled', paymentStatus: 'paid', fee: 700 }),
      visit({ id: 'expired-paid', status: 'expired', paymentStatus: 'paid', fee: 600 }),
      visit({ id: 'noshow-paid', status: 'no_show', paymentStatus: 'paid', fee: 500 }),
      visit({ id: 'waiting-paid', status: 'waiting', paymentStatus: 'paid', fee: 400 }),
      visit({ id: 'consulting-paid', status: 'consulting', paymentStatus: 'paid', fee: 300 }),
    ]);
    expect(stats.collected).toBe(800);
  });

  it('counts only completed unpaid fees as uncollected, not future waiting rows', () => {
    const stats = appointmentAnalytics([
      visit({ id: 'done-unpaid', status: 'completed', paymentStatus: 'unpaid', fee: 500 }),
      visit({ id: 'done-unmarked', status: 'completed', paymentStatus: undefined, fee: 200 }),
      visit({ id: 'future-waiting', status: 'waiting', paymentStatus: 'unpaid', fee: 900 }),
      visit({ id: 'late', status: 'late', paymentStatus: 'unpaid', fee: 900 }),
      visit({ id: 'consulting', status: 'consulting', paymentStatus: 'unpaid', fee: 900 }),
      visit({ id: 'cancelled-unpaid', status: 'cancelled', paymentStatus: 'unpaid', fee: 900 }),
      visit({ id: 'noshow-unpaid', status: 'no_show', paymentStatus: 'unpaid', fee: 900 }),
      visit({ id: 'expired-unpaid', status: 'expired', paymentStatus: 'unpaid', fee: 900 }),
    ]);
    expect(stats.uncollected).toBe(700);
    expect(stats.collected).toBe(0);
  });

  it('collected + uncollected equals the fees of completed visits only', () => {
    const stats = appointmentAnalytics([
      visit({ id: 'a', status: 'completed', paymentStatus: 'paid', fee: 800 }),
      visit({ id: 'b', status: 'completed', paymentStatus: 'unpaid', fee: 500 }),
      visit({ id: 'c', status: 'waiting', paymentStatus: 'paid', fee: 1000 }),
      visit({ id: 'd', status: 'no_show', paymentStatus: 'unpaid', fee: 1000 }),
    ]);
    expect(stats.collected + stats.uncollected).toBe(1300);
    expect(stats.completed).toBe(2);
  });
});
