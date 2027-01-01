import { describe, it, expect } from 'vitest';
import {
  BillingSummary,
  DoctorReconciliation,
  OpsAppointment,
  auditActionLabel,
  auditDetailSummary,
  formatTaka,
  publicStatItems,
  reconciliationBalances,
  reconciliationLines,
  scheduleDayIndex,
  scheduleTimeToMinutes,
  serialFeeRows,
  sortQueueForDisplay,
  summariseQueue,
  validateScheduleDays,
} from '../utils/adminOps';

const appt = (patch: Partial<OpsAppointment> = {}): OpsAppointment => ({
  id: 'a1',
  serial_number: 1,
  status: 'waiting',
  patient_name: 'QA Patient',
  patient_phone: '01300000001',
  patient_age: 40,
  patient_gender: 'Female',
  appointment_time: '15:00',
  fee: 500,
  payment_status: 'unpaid',
  serial_fee_status: 'legacy',
  booking_source: 'online',
  category: 'normal',
  has_prescription: false,
  arrival_time: null,
  created_at: '2027-01-01T00:00:00Z',
  ...patch,
});

describe('hospital queue summary', () => {
  it('reports now-serving and next serial from live statuses only', () => {
    const summary = summariseQueue([
      appt({ id: '1', serial_number: 1, status: 'completed' }),
      appt({ id: '2', serial_number: 2, status: 'consulting' }),
      appt({ id: '3', serial_number: 5, status: 'waiting' }),
      appt({ id: '4', serial_number: 4, status: 'late' }),
      appt({ id: '5', serial_number: 3, status: 'cancelled' }),
      appt({ id: '6', serial_number: 6, status: 'no_show' }),
    ]);
    expect(summary).toMatchObject({
      total: 6, waiting: 1, late: 1, consulting: 1,
      completed: 1, cancelled: 1, noShow: 1,
      nowServingSerial: 2, nextSerial: 4,
    });
  });

  it('returns null serials for an empty or finished queue, never a false zero', () => {
    expect(summariseQueue([]).nowServingSerial).toBeNull();
    expect(summariseQueue([]).nextSerial).toBeNull();
    const done = summariseQueue([appt({ status: 'completed' })]);
    expect(done.nowServingSerial).toBeNull();
    expect(done.nextSerial).toBeNull();
  });

  it('sorts consulting, then waiting/late by serial, then finished visits', () => {
    const sorted = sortQueueForDisplay([
      appt({ id: 'done', serial_number: 1, status: 'completed' }),
      appt({ id: 'wait5', serial_number: 5, status: 'waiting' }),
      appt({ id: 'now', serial_number: 3, status: 'consulting' }),
      appt({ id: 'wait4', serial_number: 4, status: 'late' }),
    ]);
    expect(sorted.map(a => a.id)).toEqual(['now', 'wait4', 'wait5', 'done']);
  });
});

const billing: BillingSummary = {
  visits: 19, // confirmed visits: paid+free+exempt+credit+legacy (pending/refunded excluded)
  completed: 15,
  consultation_collected: 6000,
  consultation_uncollected: 1500,
  serial_fee_paid_count: 8,
  serial_fee_paid_amount: 160,
  serial_fee_free_count: 5,
  serial_fee_exempt_count: 2,
  serial_fee_credit_count: 1,
  serial_fee_pending_count: 1,
  serial_fee_refunded_count: 1,
  serial_fee_legacy_count: 3,
};

describe('serial-fee breakdown', () => {
  it('explains every fee status including free and exempt counts', () => {
    const rows = serialFeeRows(billing);
    const byLabel = Object.fromEntries(rows.map(r => [r.label, r]));
    expect(byLabel['Paid serial fees (৳20)']).toMatchObject({ count: 8, amount: 160 });
    expect(byLabel['Free bookings (first 5)'].count).toBe(5);
    expect(byLabel['Exempt (report visits)'].count).toBe(2);
    expect(byLabel['Payment pending'].note).toMatch(/not counted as visits/);
    // Paid + free + exempt + credit + legacy accounts for every counted visit.
    const counted = rows
      .filter(r => !/pending|refunded/i.test(r.label))
      .reduce((sum, r) => sum + (r.count ?? 0), 0);
    expect(counted).toBe(billing.visits);
  });
});

// Mirrors the 31 Dec QA shape: 8 doctor accounts, 5 public-listed.
const reconciliation: DoctorReconciliation = {
  total_doctors: 8,
  public_listed: 5,
  hospital_assigned: 5,
  public_and_assigned: 5,
  not_public_reasons: {
    pending: 1,
    rejected: 0,
    suspended: 1,
    approved_unverified: 1,
    demo: 0,
    other_status: 0,
  },
  unassigned_public: 0,
  assigned_not_public: 0,
  inactive_links_only: 1,
  hospitals_total: 3,
  hospitals_with_active_doctors: 1,
  branches_total: 2,
  branches_with_manager: 1,
};

describe('doctor-count reconciliation', () => {
  it('balances: public + reasons = total, assigned splits add up', () => {
    expect(reconciliationBalances(reconciliation)).toBe(true);
    expect(reconciliationBalances({ ...reconciliation, total_doctors: 9 })).toBe(false);
    expect(reconciliationBalances({ ...reconciliation, unassigned_public: 1 })).toBe(false);
  });

  it('explains the gap with named reasons and hides zero reasons', () => {
    const lines = reconciliationLines(reconciliation);
    const labels = lines.map(l => l.label);
    expect(labels).toContain('Doctor accounts (total)');
    expect(labels).toContain('Not public — pending approval');
    expect(labels).toContain('Not public — approved but bmdc-unverified');
    expect(labels).toContain('Not public — suspended');
    expect(labels).not.toContain('Not public — rejected');
    expect(labels).toContain('Hospitals without active doctors');
    expect(lines.find(l => l.label === 'Hospitals without active doctors')?.count).toBe(2);
    expect(lines.find(l => l.label === 'Branches without a manager')?.count).toBe(1);
    // Every line carries a plain-language explanation.
    expect(lines.every(l => l.explanation.length > 10)).toBe(true);
  });
});

describe('public platform stats', () => {
  it('shows only real, non-zero counts', () => {
    expect(publicStatItems(null)).toEqual([]);
    expect(publicStatItems(undefined)).toEqual([]);
    expect(publicStatItems({
      public_doctors: 5, hospitals: 1, branches: 0, completed_visits: 0,
    })).toEqual([
      { label: 'Verified doctors', value: 5 },
      { label: 'Hospitals', value: 1 },
    ]);
    expect(publicStatItems({
      public_doctors: 0, hospitals: 0, branches: 0, completed_visits: 0,
    })).toEqual([]);
  });
});

describe('audit log shaping', () => {
  it('labels known actions and humanises unknown ones', () => {
    expect(auditActionLabel('hospital_branch_deleted')).toBe('Branch deleted');
    expect(auditActionLabel('pricing_settings_updated')).toBe('Serial pricing settings updated');
    expect(auditActionLabel('some_future_action')).toBe('Some future action');
  });

  it('summarises details without leaking long ids or secret-like fields', () => {
    expect(auditDetailSummary({ approved: true, hospital_id: 'abc' }))
      .toBe('approved: true · hospital id: abc');
    expect(auditDetailSummary({ password: 'hunter2', token: 'x' })).toBe('');
    expect(auditDetailSummary({ note: 'x'.repeat(100) })).toBe('');
    expect(auditDetailSummary(null)).toBe('');
    expect(auditDetailSummary({ nested: { a: 1 } })).toBe('');
  });
});

describe('chamber schedule validation', () => {
  it('accepts a normal evening chamber week', () => {
    expect(validateScheduleDays([
      { day: 6, start_time: '15:00', end_time: '21:00', max_patients: 30 },
      { day: 0, start_time: '3:00 PM', end_time: '9:00 PM', max_patients: 25 },
    ])).toBeNull();
    expect(validateScheduleDays([])).toBeNull();
  });

  it('rejects duplicate days, inverted times and bad limits', () => {
    expect(validateScheduleDays([
      { day: 1, start_time: '15:00', end_time: '21:00', max_patients: 30 },
      { day: 1, start_time: '10:00', end_time: '12:00', max_patients: 10 },
    ])).toMatch(/only once/);
    expect(validateScheduleDays([
      { day: 1, start_time: '21:00', end_time: '15:00', max_patients: 30 },
    ])).toMatch(/after the start/);
    expect(validateScheduleDays([
      { day: 1, start_time: '15:00', end_time: '21:00', max_patients: 0 },
    ])).toMatch(/1–500/);
    expect(validateScheduleDays([
      { day: 7, start_time: '15:00', end_time: '21:00', max_patients: 30 },
    ])).toMatch(/Sunday to Saturday/);
  });

  it('parses 12h and 24h times and rejects nonsense', () => {
    expect(scheduleTimeToMinutes('15:00')).toBe(900);
    expect(scheduleTimeToMinutes('3:00 PM')).toBe(900);
    expect(scheduleTimeToMinutes('12:00 AM')).toBe(0);
    expect(scheduleTimeToMinutes('12:00 PM')).toBe(720);
    expect(scheduleTimeToMinutes('25:00')).toBeNull();
    expect(scheduleTimeToMinutes('3:99 PM')).toBeNull();
    expect(scheduleTimeToMinutes('evening')).toBeNull();
  });

  it('normalises stored day_of_week values', () => {
    expect(scheduleDayIndex('Monday')).toBe(1);
    expect(scheduleDayIndex('sat')).toBe(6);
    expect(scheduleDayIndex('0')).toBe(0);
    expect(scheduleDayIndex(3)).toBe(3);
    expect(scheduleDayIndex('Funday')).toBe(-1);
  });
});

describe('taka formatting', () => {
  it('formats amounts and dashes missing values', () => {
    expect(formatTaka(1500)).toBe('৳1,500');
    expect(formatTaka(0)).toBe('৳0');
    expect(formatTaka(null)).toBe('—');
    expect(formatTaka(undefined)).toBe('—');
  });
});
