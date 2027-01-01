/**
 * Pure data-shaping for hospital-admin ops and super-admin completeness
 * (slice C). Everything here is deterministic and unit-tested in
 * tests/admin-ops.test.ts; components only render what these return.
 * No clinical fields ever pass through these shapes.
 */

export interface OpsAppointment {
  id: string;
  serial_number: number;
  status: string;
  patient_name: string;
  patient_phone: string;
  patient_age: number | null;
  patient_gender: string | null;
  appointment_time: string;
  fee: number;
  payment_status: string;
  serial_fee_status: string;
  booking_source: string | null;
  category: string | null;
  has_prescription: boolean;
  arrival_time: string | null;
  created_at: string;
}

export interface OpsChamberQueue {
  chamber_id: string;
  doctor_id: string;
  doctor_name: string;
  specialty: string | null;
  branch_name: string | null;
  sector_name: string | null;
  status: string;
  session_status: string | null;
  is_doctor_arrived: boolean;
  delay_minutes: number;
  appointments: OpsAppointment[];
}

export interface QueueSummary {
  total: number;
  waiting: number;
  late: number;
  consulting: number;
  completed: number;
  cancelled: number;
  noShow: number;
  expired: number;
  /** Serial currently in consultation, or null when nobody is being seen. */
  nowServingSerial: number | null;
  /** Lowest waiting/late serial, or null when the queue is empty. */
  nextSerial: number | null;
}

const ACTIVE_QUEUE_STATUSES = ['waiting', 'late', 'consulting'];

export function summariseQueue(appointments: OpsAppointment[]): QueueSummary {
  const count = (status: string) => appointments.filter(a => a.status === status).length;
  const consulting = appointments
    .filter(a => a.status === 'consulting')
    .sort((a, b) => a.serial_number - b.serial_number)[0];
  const next = appointments
    .filter(a => a.status === 'waiting' || a.status === 'late')
    .sort((a, b) => a.serial_number - b.serial_number)[0];
  return {
    total: appointments.length,
    waiting: count('waiting'),
    late: count('late'),
    consulting: count('consulting'),
    completed: count('completed'),
    cancelled: count('cancelled'),
    noShow: count('no_show'),
    expired: count('expired'),
    nowServingSerial: consulting ? consulting.serial_number : null,
    nextSerial: next ? next.serial_number : null,
  };
}

/** Active queue first (by serial), then finished visits (by serial). */
export function sortQueueForDisplay(appointments: OpsAppointment[]): OpsAppointment[] {
  const rank = (a: OpsAppointment) =>
    a.status === 'consulting' ? 0 : ACTIVE_QUEUE_STATUSES.includes(a.status) ? 1 : 2;
  return [...appointments].sort(
    (a, b) => rank(a) - rank(b) || a.serial_number - b.serial_number,
  );
}

export interface BillingSummary {
  visits: number;
  completed: number;
  consultation_collected: number;
  consultation_uncollected: number;
  serial_fee_paid_count: number;
  serial_fee_paid_amount: number;
  serial_fee_free_count: number;
  serial_fee_exempt_count: number;
  serial_fee_credit_count: number;
  serial_fee_pending_count: number;
  serial_fee_refunded_count: number;
  serial_fee_legacy_count: number;
}

export interface BillingRow {
  label: string;
  count: number | null;
  amount: number | null;
  note: string;
}

/**
 * Serial-fee breakdown rows. The ৳20 fee splits ৳10 chamber-side /
 * ৳10 platform-side; free/exempt/credit rows explain why a booking
 * produced no fee instead of looking like missing money.
 */
export function serialFeeRows(summary: BillingSummary): BillingRow[] {
  return [
    { label: 'Paid serial fees (৳20)', count: summary.serial_fee_paid_count, amount: summary.serial_fee_paid_amount, note: 'Splits ৳10 chamber-side / ৳10 platform-side' },
    { label: 'Free bookings (first 5)', count: summary.serial_fee_free_count, amount: 0, note: 'No fee charged by design' },
    { label: 'Exempt (report visits)', count: summary.serial_fee_exempt_count, amount: 0, note: 'Report-discussion visits at exempt chambers' },
    { label: 'Paid from credit', count: summary.serial_fee_credit_count, amount: null, note: 'Covered by patient credit balance' },
    { label: 'Payment pending', count: summary.serial_fee_pending_count, amount: null, note: 'Checkout started, not confirmed — not counted as visits' },
    { label: 'Refunded', count: summary.serial_fee_refunded_count, amount: null, note: 'Fee returned; excluded from visit counts' },
    { label: 'Legacy (before serial fees)', count: summary.serial_fee_legacy_count, amount: 0, note: 'Booked before the serial-fee model' },
  ];
}

export interface DoctorReconciliation {
  total_doctors: number;
  public_listed: number;
  hospital_assigned: number;
  public_and_assigned: number;
  not_public_reasons: {
    pending: number;
    rejected: number;
    suspended: number;
    approved_unverified: number;
    demo: number;
    other_status: number;
  };
  unassigned_public: number;
  assigned_not_public: number;
  inactive_links_only: number;
  hospitals_total: number;
  hospitals_with_active_doctors: number;
  branches_total: number;
  branches_with_manager: number;
}

export interface ReconciliationLine {
  label: string;
  count: number;
  explanation: string;
}

/**
 * Turns raw counts into an auditable explanation. Invariants the tests pin:
 * public_listed + sum(not_public_reasons) = total_doctors, and
 * public_and_assigned + unassigned_public = public_listed.
 */
export function reconciliationLines(r: DoctorReconciliation): ReconciliationLine[] {
  const reasons = r.not_public_reasons;
  const lines: ReconciliationLine[] = [
    { label: 'Doctor accounts (total)', count: r.total_doctors, explanation: 'Every profile with the DOCTOR role, any status.' },
    { label: 'Public-listed', count: r.public_listed, explanation: 'Approved, BMDC-verified and not a demo account — exactly what patients see in search.' },
    { label: 'Hospital-assigned', count: r.hospital_assigned, explanation: 'Has an active link to at least one hospital roster.' },
    { label: 'Public and hospital-assigned', count: r.public_and_assigned, explanation: 'Visible to patients and on a hospital roster.' },
    { label: 'Public but unassigned', count: r.unassigned_public, explanation: 'Patients can book them, but no hospital roster claims them (own chamber only).' },
    { label: 'Assigned but not public', count: r.assigned_not_public, explanation: 'On a hospital roster but not patient-visible — see the reasons below.' },
  ];
  const reasonLines: [string, number, string][] = [
    ['Pending approval', reasons.pending, 'Registered, awaiting super-admin review.'],
    ['Approved but BMDC-unverified', reasons.approved_unverified, 'Approved account without a matching verification record — hidden from patients until verified.'],
    ['Rejected', reasons.rejected, 'Application refused.'],
    ['Suspended', reasons.suspended, 'Access removed (e.g. removed from a hospital team).'],
    ['Demo accounts', reasons.demo, 'Seeded demo doctors, excluded from the public directory.'],
    ['Other status', reasons.other_status, 'Any status outside pending/approved/rejected/suspended — investigate if non-zero.'],
  ];
  for (const [label, count, explanation] of reasonLines) {
    if (count > 0) lines.push({ label: `Not public — ${label.toLowerCase()}`, count, explanation });
  }
  if (r.inactive_links_only > 0) {
    lines.push({
      label: 'Inactive hospital links only',
      count: r.inactive_links_only,
      explanation: 'Previously on a roster, link deactivated (removed) — not counted as assigned.',
    });
  }
  if (r.hospitals_total > r.hospitals_with_active_doctors) {
    lines.push({
      label: 'Hospitals without active doctors',
      count: r.hospitals_total - r.hospitals_with_active_doctors,
      explanation: 'Hospital rows with no actively linked doctor — excluded from the public hospital count.',
    });
  }
  if (r.branches_total > r.branches_with_manager) {
    lines.push({
      label: 'Branches without a manager',
      count: r.branches_total - r.branches_with_manager,
      explanation: 'Branch exists but no branch-manager account is assigned.',
    });
  }
  return lines;
}

/** True when the reconciliation arithmetic is internally consistent. */
export function reconciliationBalances(r: DoctorReconciliation): boolean {
  const reasons = r.not_public_reasons;
  const notPublic =
    reasons.pending + reasons.rejected + reasons.suspended +
    reasons.approved_unverified + reasons.demo + reasons.other_status;
  return (
    r.public_listed + notPublic === r.total_doctors &&
    r.public_and_assigned + r.unassigned_public === r.public_listed &&
    r.public_and_assigned + r.assigned_not_public === r.hospital_assigned
  );
}

export interface PublicPlatformStats {
  public_doctors: number;
  hospitals: number;
  branches: number;
  completed_visits: number;
}

export interface PublicStatItem {
  label: string;
  value: number;
}

/**
 * Public stats are shown only when they are real and non-zero: a loading,
 * failed or all-zero response renders nothing rather than a fabricated or
 * false-zero figure.
 */
export function publicStatItems(stats: PublicPlatformStats | null | undefined): PublicStatItem[] {
  if (!stats) return [];
  const items: PublicStatItem[] = [
    { label: 'Verified doctors', value: stats.public_doctors },
    { label: 'Hospitals', value: stats.hospitals },
    { label: 'Branches', value: stats.branches },
    { label: 'Completed visits', value: stats.completed_visits },
  ];
  return items.filter(item => Number.isFinite(item.value) && item.value > 0);
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  hospital_registration_reviewed: 'Hospital registration reviewed',
  pricing_settings_updated: 'Serial pricing settings updated',
  hospital_account_created: 'Hospital account created',
  doctor_linked: 'Doctor linked to hospital',
  hospital_access_removed: 'Hospital access removed',
  hospital_request_reviewed: 'Doctor chamber request reviewed',
  hospital_profile_updated: 'Hospital profile updated',
  hospital_chamber_schedule_updated: 'Chamber schedule updated',
  hospital_branch_updated: 'Branch updated',
  hospital_branch_deleted: 'Branch deleted',
  hospital_sector_updated: 'Sector updated',
  hospital_sector_deleted: 'Sector deleted',
};

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ??
    action.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());
}

/** One-line, non-sensitive summary of an audit entry's new_data payload. */
export function auditDetailSummary(newData: Record<string, unknown> | null | undefined): string {
  if (!newData || typeof newData !== 'object') return '';
  const parts: string[] = [];
  for (const [key, value] of Object.entries(newData)) {
    if (value === null || value === undefined) continue;
    if (typeof value === 'object') continue;
    const text = String(value);
    // Never surface long identifiers or anything that looks like a secret.
    if (text.length > 60 || /password|token|secret|key/i.test(key)) continue;
    parts.push(`${key.replace(/_/g, ' ')}: ${text}`);
  }
  return parts.join(' · ');
}

export interface ScheduleDayInput {
  day: number; // 0 = Sunday … 6 = Saturday
  start_time: string;
  end_time: string;
  max_patients: number;
}

const TIME_PATTERN = /^([0-9]{1,2}):([0-9]{2})\s*(AM|PM)?$/i;

export function scheduleTimeToMinutes(time: string): number | null {
  const match = TIME_PATTERN.exec(time.trim());
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  if (minute > 59) return null;
  const meridiem = match[3]?.toUpperCase();
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour = hour % 12 + (meridiem === 'PM' ? 12 : 0);
  } else if (hour > 23) {
    return null;
  }
  return hour * 60 + minute;
}

/** Client-side mirror of the RPC validation, for instant form feedback. */
export function validateScheduleDays(days: ScheduleDayInput[]): string | null {
  const seen = new Set<number>();
  for (const entry of days) {
    if (!Number.isInteger(entry.day) || entry.day < 0 || entry.day > 6) {
      return 'Each schedule day must be Sunday to Saturday.';
    }
    if (seen.has(entry.day)) return 'Each weekday can appear only once.';
    seen.add(entry.day);
    const start = scheduleTimeToMinutes(entry.start_time);
    const end = scheduleTimeToMinutes(entry.end_time);
    if (start === null || end === null) return 'Times must look like 15:00 or 3:00 PM.';
    if (end <= start) return 'Session end time must be after the start time.';
    if (!Number.isInteger(entry.max_patients) || entry.max_patients < 1 || entry.max_patients > 500) {
      return 'Max patients per session must be 1–500.';
    }
  }
  return null;
}

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Normalises a stored day_of_week ('Monday', 'mon', '1') to 0–6, or -1. */
export function scheduleDayIndex(dayOfWeek: string | number): number {
  const input = String(dayOfWeek).trim().toLowerCase();
  if (/^[0-6]$/.test(input)) return Number(input);
  return DAY_NAMES.findIndex(name => name.toLowerCase().startsWith(input.slice(0, 3)));
}

export function formatTaka(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  return `৳${Number(amount).toLocaleString('en-IN')}`;
}
