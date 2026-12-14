import type { Appointment } from '../types';

export const ACTIVE_STATUSES = ['waiting', 'consulting', 'late'] as const;
export const isActiveStatus = (status: string) => ACTIVE_STATUSES.some(s => s === status);
export function clinicDate(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export function effectiveStatus(status: string, date: string, today = clinicDate()): Appointment['status'] {
  return (date < today && isActiveStatus(status) ? 'expired' : status) as Appointment['status'];
}
export function isLiveAppointment(a: Pick<Appointment, 'status' | 'date' | 'isVisibleToPatient'>, today = clinicDate()) {
  return a.date === today && isActiveStatus(a.status) && a.isVisibleToPatient !== false;
}
export function doctorDisplayName(name: string) {
  return `Dr. ${name.replace(/^(?:dr\.?\s*)+/i, '').trim()}`;
}
export function consultationMinutes(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 && n <= 180 ? n : 15;
}
/** A serial is an identifier, never a count of people still waiting. */
export function queueEstimate({ appointment, queue, now = new Date(), duration = 15, delayMinutes = 0, delayStartedAt, paused = false }:
  { appointment: Appointment; queue: Appointment[]; now?: Date; duration?: number; delayMinutes?: number; delayStartedAt?: string | null; paused?: boolean }) {
  if (!isLiveAppointment(appointment, clinicDate(now))) return null;
  const active = queue.filter(a => a.doctorId === appointment.doctorId && a.hospitalId === appointment.hospitalId && isLiveAppointment(a, appointment.date));
  const serving = active.find(a => a.status === 'consulting');
  const waitingAhead = active.filter(a => a.id !== appointment.id && a.status !== 'consulting' && a.serialNumber < appointment.serialNumber);
  const mins = consultationMinutes(duration);
  const servingRemaining = serving && serving.id !== appointment.id
    ? Math.max(0, mins - (serving.consultationStartTime ? (now.getTime() - serving.consultationStartTime) / 60000 : 0)) : 0;
  const parsedDelay = delayStartedAt ? Date.parse(delayStartedAt) : NaN;
  const delayRemaining = paused ? Math.max(0, delayMinutes - (Number.isFinite(parsedDelay) ? (now.getTime() - parsedDelay) / 60000 : 0)) : 0;
  const start = appointment.time.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  let baseline = now.getTime();
  if (start) {
    let hour = Number(start[1]);
    if (start[3]) hour = hour % 12 + (start[3].toUpperCase() === 'PM' ? 12 : 0);
    const scheduled = Date.parse(`${appointment.date}T${String(hour).padStart(2,'0')}:${start[2]}:00+06:00`);
    if (Number.isFinite(scheduled)) baseline = Math.max(baseline, scheduled);
  }
  const isMyTurn = serving?.id === appointment.id;
  const estimatedTime = new Date(isMyTurn ? now.getTime() : baseline + (waitingAhead.length * mins + servingRemaining + delayRemaining) * 60000);
  return { patientsAhead: isMyTurn ? 0 : waitingAhead.length + (serving && serving.id !== appointment.id ? 1 : 0), estimatedTime,
    waitTimeMinutes: Math.max(0, Math.ceil((estimatedTime.getTime() - now.getTime()) / 60000)),
    arrivalTime: new Date(Math.max(now.getTime(), estimatedTime.getTime() - 15 * 60000)),
    servingToken: serving?.serialNumber ?? 0, totalToday: queue.filter(a => a.status !== 'cancelled' && a.status !== 'expired').length, queue };
}
