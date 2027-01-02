import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { isAuthRejection } from '../utils/authSession';
import { loginIdentifier, rateLimitBuckets } from '../supabase/functions/auth-bridge/rateLimit';
import { appointmentStart, generateGoogleCalendarLink } from '../utils/calendar';
import { chamberSlots, sessionBookingCapacity, walkInHours } from '../utils/booking';
import type { PracticeChamber } from '../storage';

// --- storage mocks: chainable PostgREST-like builder over in-memory rows ---
const mocks = vi.hoisted(() => ({
  appointments: [] as any[],
  medicines: [] as any[],
  queueUpdateData: [{ reserved_slots_count: 3 }] as any[],
  calls: [] as any[],
}));
vi.mock('../supabase', () => ({
  supabase: {
    rpc: vi.fn(async () => ({ data: null, error: null })),
    from: (table: string) => {
      const chain: any = {
        select: (...a: any[]) => { mocks.calls.push(['select', table, ...a]); return chain; },
        eq: (...a: any[]) => { mocks.calls.push(['eq', table, ...a]); return chain; },
        gte: (...a: any[]) => { mocks.calls.push(['gte', table, ...a]); return chain; },
        lte: (...a: any[]) => { mocks.calls.push(['lte', table, ...a]); return chain; },
        order: (...a: any[]) => { mocks.calls.push(['order', table, ...a]); return chain; },
        range: async (from: number, to: number) => {
          mocks.calls.push(['range', table, from, to]);
          const rows = table === 'appointments' ? mocks.appointments : mocks.medicines;
          // Simulate the PostgREST 1000-row cap: a single request never
          // returns more than 1000 rows however wide the range is.
          return { data: rows.slice(from, Math.min(to + 1, from + 1000)), error: null };
        },
        update: (payload: any) => { mocks.calls.push(['update', table, payload]); return chain; },
        insert: async (rows: any) => { mocks.calls.push(['insert', table, rows]); return { error: null }; },
      };
      // update(...).eq(...).select(...) is awaited directly
      const origSelect = chain.select;
      chain.select = (...a: any[]) => {
        if (mocks.calls.some(c => c[0] === 'update' && c[1] === table)) {
          mocks.calls.push(['select-after-update', table, ...a]);
          return Promise.resolve({ data: mocks.queueUpdateData, error: null });
        }
        return origSelect(...a);
      };
      return chain;
    },
  },
}));
import { fetchAppointments, fetchMedicineCatalog, fetchAllPages, updateReservedSlotsCount } from '../storage';

const apptRow = (i: number) => ({
  id: `a-${String(i).padStart(5, '0')}`, patient_id: 'p', patient_name: 'QA', doctor_id: 'd',
  hospital_id: 'c', appointment_date: '2027-01-01', appointment_time: '17:00', status: 'completed',
  serial_number: i + 1, fee: 500, payment_status: 'paid',
});

beforeEach(() => { mocks.calls = []; mocks.queueUpdateData = [{ reserved_slots_count: 3 }]; });

describe('finding 9: legacy SQL neutralized', () => {
  const files = ['SETUP_DOCOCLOCK.sql', 'MIGRATION_FEATURES.sql', 'MIGRATION_REDESIGN.sql',
    'MIGRATION_HOSPITAL_HIERARCHY.sql', 'MIGRATION_THEME_SETTINGS.sql',
    'MIGRATION_EMAIL_OTP_HARDENING.sql', 'MIGRATION_ILLUSTRATIONS_BUCKET.sql', 'ADD_ASSISTANT_ROLE.sql'];
  it.each(files)('%s raises if run and has no open policies/grants/seeds', (file) => {
    const sql = readFileSync(file, 'utf8');
    expect(sql).toContain('RAISE EXCEPTION');
    const executable = sql.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
    expect(executable).not.toMatch(/CREATE POLICY|DROP POLICY|GRANT\s|INSERT INTO|USING\s*\(\s*true\s*\)|DISABLE ROW LEVEL/i);
    expect(sql).not.toMatch(/SuperAdmin@|HospitalAdmin@/);
  });
  it('keeps the CREATE TABLE definitions the DB tests extract', () => {
    const count = (f: string) => (readFileSync(f, 'utf8').match(/CREATE TABLE IF NOT EXISTS[\s\S]*?\n\);/g) || []).length;
    expect(count('SETUP_DOCOCLOCK.sql')).toBe(19);
    expect(count('MIGRATION_FEATURES.sql')).toBe(3);
    expect(count('MIGRATION_REDESIGN.sql')).toBe(2);
  });
  it('CLAUDE.md points at supabase/migrations, not running legacy files', () => {
    const md = readFileSync('CLAUDE.md', 'utf8');
    expect(md).toContain('supabase/migrations/');
    expect(md).not.toMatch(/run once each in the Supabase SQL editor/i);
    expect(md).not.toContain('Full database schema + seed data');
  });
});

describe('finding 10: only server auth rejection logs out', () => {
  it.each([
    [{ status: 401, message: 'Invalid JWT' }, true],
    [{ status: 403, message: 'Forbidden' }, true],
    [{ status: 400, name: 'AuthSessionMissingError', message: 'Auth session missing!' }, true],
    [{ code: 'PGRST301', message: 'JWT expired' }, true],
    [{ code: 'refresh_token_not_found', status: 400, message: 'Invalid Refresh Token' }, true],
    [{ name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' }, false],
    [{ status: 0, message: 'Network request failed' }, false],
    [{ status: 503, message: 'Service unavailable' }, false],
    [{ status: 500, message: 'Internal error' }, false],
    [{ status: 429, message: 'Too many requests' }, false],
    [{ message: 'Failed to fetch' }, false],
    [new TypeError('Failed to fetch'), false],
    [null, false],
    [undefined, false],
  ])('%o -> %s', (err, expected) => expect(isAuthRejection(err)).toBe(expected));
});

describe('finding 14: rate limit by account+IP, raised shared-IP cap', () => {
  it('login tight limit is account+IP; the account-wide cap is higher and checked last', () => {
    const buckets = rateLimitBuckets('login', 'bmdc-123', '203.0.113.9');
    expect(buckets).toContainEqual({ key: 'account-ip:bmdc-123:203.0.113.9', limit: 10, windowSeconds: 900 });
    expect(buckets[buckets.length - 1]).toEqual({ key: 'account:login:bmdc-123', limit: 100, windowSeconds: 900 });
    // A different source IP gets its own budget for the same doctor.
    expect(rateLimitBuckets('login', 'bmdc-123', '198.51.100.2')[0].key).not.toBe(buckets[0].key);
  });
  it('guessing one account from many IPs is capped, and one IP cannot lock the doctor out', () => {
    const used = new Map<string, number>();
    // Same stop-at-first-refusal loop as auth-bridge.
    const attempt = (ip: string) => rateLimitBuckets('login', 'a-1', ip).every(b => {
      used.set(b.key, (used.get(b.key) ?? 0) + 1);
      return used.get(b.key)! <= b.limit;
    });
    for (let i = 0; i < 500; i++) attempt('198.51.100.1');
    expect(attempt('203.0.113.9')).toBe(true);
    let allowed = 0;
    for (let i = 0; i < 5000; i++) if (attempt(`10.0.${i >> 8}.${i & 255}`)) allowed++;
    expect(allowed).toBeLessThan(100);
  });
  it('wildcard spellings of a BMDC number are one account; emails are untouched', () => {
    for (const raw of ['A-1', ' a-1% ', 'a-1%%', 'a_-1*', 'a\\-1', 'a-1 %'])
      expect(loginIdentifier('login', 'DOCTOR', raw)).toBe('a-1');
    expect(loginIdentifier('login', 'PATIENT', 'Jo_Doe@x.test')).toBe('jo_doe@x.test');
    expect(loginIdentifier('recovery', 'DOCTOR', 'jo_doe@x.test')).toBe('jo_doe@x.test');
  });
  it('shared clinic IP cap is raised above 60 and actions do not share it', () => {
    const ipBucket = (a: string) => rateLimitBuckets(a, 'x@y.z', '203.0.113.9').find(b => b.key.startsWith('ip:'))!;
    expect(ipBucket('login').limit).toBeGreaterThan(60);
    expect(new Set(['login', 'google', 'contact', 'recovery'].map(a => ipBucket(a).key)).size).toBe(4);
    // Google/contact no longer fall back to a 10/15-min action:ip account key.
    expect(rateLimitBuckets('google', '', '203.0.113.9').every(b => b.limit > 10)).toBe(true);
  });
  it('no limit exceeds the consume_auth_attempt RPC bound of 100', () => {
    for (const a of ['login', 'recovery', 'google', 'contact', 'bogus'])
      for (const b of rateLimitBuckets(a, 'id', '1.2.3.4')) expect(b.limit).toBeLessThanOrEqual(100);
  });
});

describe('finding 16: pagination past the 1000-row cap', () => {
  it('fetchAppointments returns all 1200 history rows via range pages', async () => {
    mocks.appointments = Array.from({ length: 1200 }, (_, i) => apptRow(i));
    const rows = await fetchAppointments({ doctorId: 'd' });
    expect(rows).toHaveLength(1200);
    expect(rows[1199].serialNumber).toBe(1200);
    const ranges = mocks.calls.filter(c => c[0] === 'range' && c[1] === 'appointments');
    expect(ranges.length).toBeGreaterThan(1);
    expect(ranges[0].slice(2)).toEqual([0, 499]);
  });
  it('fetchAppointments applies the date range server-side', async () => {
    mocks.appointments = [apptRow(0)];
    await fetchAppointments({ doctorId: 'd', fromDate: '2027-01-01', toDate: '2027-12-31' });
    expect(mocks.calls).toContainEqual(['gte', 'appointments', 'appointment_date', '2027-01-01']);
    expect(mocks.calls).toContainEqual(['lte', 'appointments', 'appointment_date', '2027-12-31']);
  });
  it('fetchMedicineCatalog returns all 1100 medicines', async () => {
    mocks.medicines = Array.from({ length: 1100 }, (_, i) => ({ id: `m-${i}`, name: `Med ${i}` }));
    const rows = await fetchMedicineCatalog();
    expect(rows).toHaveLength(1100);
    expect(mocks.calls.filter(c => c[0] === 'range' && c[1] === 'medicines').length).toBeGreaterThan(1);
  });
  it('fetchAllPages propagates page errors instead of returning a partial list', async () => {
    await expect(fetchAllPages(async (from) => from === 0
      ? { data: Array(500).fill(1), error: null }
      : { data: null, error: new Error('boom') })).rejects.toThrow('boom');
  });
});

describe('finding 17: reserved-places update touches only the count', () => {
  it('updates only reserved_slots_count on the existing session row', async () => {
    await updateReservedSlotsCount('doc', 'chamber', '2027-01-02', 3);
    const updates = mocks.calls.filter(c => c[0] === 'update');
    expect(updates).toEqual([['update', 'queue_sessions', { reserved_slots_count: 3 }]]);
    expect(mocks.calls.some(c => c[0] === 'insert')).toBe(false);
  });
  it('inserts a minimal row when no session exists yet', async () => {
    mocks.queueUpdateData = [];
    await updateReservedSlotsCount('doc', 'chamber', '2027-01-02', 2);
    expect(mocks.calls).toContainEqual(['insert', 'queue_sessions',
      [{ doctor_id: 'doc', hospital_id: 'chamber', session_date: '2027-01-02', reserved_slots_count: 2 }]]);
  });
});

describe('smaller: calendar events use Asia/Dhaka, not phone timezone', () => {
  it('anchors the chamber time at +06:00 and parses legacy ranges', () => {
    expect(appointmentStart({ date: '2027-01-02', time: '17:00' }).toISOString()).toBe('2027-01-02T11:00:00.000Z');
    expect(appointmentStart({ date: '2027-01-02', time: '17:00 - 21:00' }).toISOString()).toBe('2027-01-02T11:00:00.000Z');
    const link = generateGoogleCalendarLink({ date: '2027-01-02', time: '17:00', doctorName: 'Dr', hospitalName: 'H', fee: 1, serialNumber: 1 } as any);
    expect(decodeURIComponent(link)).toContain('20270102T110000Z/20270102T113000Z');
  });
});

describe('smaller: overnight schedules are bookable in the app', () => {
  // 2027-01-02 is a Saturday (day 6); 2027-01-03 Sunday (day 0).
  const chamber = { dailyBookingLimit: 40, consultationDurationMinutes: 30,
    schedule: [{ day: 6, startTime: '20:00', endTime: '02:00', dailyLimit: 40 }] } as PracticeChamber;
  it('capacity and slots span midnight', () => {
    expect(sessionBookingCapacity(chamber, '2027-01-02')).toBe(12);
    const slots = chamberSlots(chamber, '2027-01-02', Date.parse('2027-01-02T19:00:00+06:00'));
    expect(slots).toHaveLength(12);
    expect(slots[8].time).toBe('00:00');
    expect(slots[11].time).toBe('01:30');
    expect(slots.every(s => !s.elapsed)).toBe(true);
    const later = chamberSlots(chamber, '2027-01-02', Date.parse('2027-01-03T00:30:00+06:00'));
    expect(later[8].elapsed).toBe(true);
    expect(later[11].elapsed).toBe(false);
  });
  it('walk-ins are open before midnight and in the early-morning tail', () => {
    expect(walkInHours(chamber, '2027-01-02', Date.parse('2027-01-02T21:00:00+06:00')).open).toBe(true);
    expect(walkInHours(chamber, '2027-01-02', Date.parse('2027-01-02T19:00:00+06:00')).open).toBe(false);
    // 01:00 next day: today's (Sunday) schedule does not exist, tail applies.
    expect(walkInHours(chamber, '2027-01-03', Date.parse('2027-01-03T01:00:00+06:00')).open).toBe(true);
    expect(walkInHours(chamber, '2027-01-03', Date.parse('2027-01-03T03:00:00+06:00')).open).toBe(false);
  });
  it('normal same-day sessions are unchanged', () => {
    const day = { dailyBookingLimit: 40, consultationDurationMinutes: 30,
      schedule: [{ day: 6, startTime: '17:00', endTime: '21:00', dailyLimit: 40 }] } as PracticeChamber;
    expect(sessionBookingCapacity(day, '2027-01-02')).toBe(8);
    expect(walkInHours(day, '2027-01-02', Date.parse('2027-01-02T18:00:00+06:00')).open).toBe(true);
    expect(walkInHours(day, '2027-01-02', Date.parse('2027-01-02T22:00:00+06:00')).open).toBe(false);
  });
});
