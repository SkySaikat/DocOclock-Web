import type { Appointment } from '../types';

export const ACTIVE_STATUSES = ['waiting', 'consulting', 'late'] as const;
export const isActiveStatus = (status: string) => ACTIVE_STATUSES.some(s => s === status);
export function clinicDate(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export function effectiveStatus(status: string, date: string, today = clinicDate(), expiresAt?: string | null, now = Date.now()): Appointment['status'] {
  return (['waiting','late'].includes(status) && (date < today || (!!expiresAt && Date.parse(expiresAt)<=now)) ? 'expired' : status) as Appointment['status'];
}
export function isLiveAppointment(a: Pick<Appointment, 'status' | 'date' | 'isVisibleToPatient'>, today = clinicDate()) {
  return a.date === today && isActiveStatus(a.status) && a.isVisibleToPatient !== false;
}
export function doctorDisplayName(name: string) {
  const plain=name.replace(/^(?:dr\.?\s*)+/i, '').trim();
  return `Dr. ${plain===plain.toLowerCase()?plain.replace(/\b[a-z]/g,c=>c.toUpperCase()):plain}`;
}
export function consultationMinutes(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 && n <= 180 ? n : 15;
}
export const queueOrder=(a: Pick<Appointment,'serialNumber'|'bookingSlotNumber'>, b: Pick<Appointment,'serialNumber'|'bookingSlotNumber'>) =>
  (a.bookingSlotNumber ?? a.serialNumber)-(b.bookingSlotNumber ?? b.serialNumber) || a.serialNumber-b.serialNumber;
/** A serial is an identifier, never a count of people still waiting. */
export function queueEstimate({ appointment, queue, now = new Date(), duration = 15, delayMinutes = 0, delayStartedAt, paused = false }:
  { appointment: Appointment; queue: Appointment[]; now?: Date; duration?: number; delayMinutes?: number; delayStartedAt?: string | null; paused?: boolean }) {
  if (!isLiveAppointment(appointment, clinicDate(now))) return null;
  const active = queue.filter(a => a.doctorId === appointment.doctorId && a.hospitalId === appointment.hospitalId && isLiveAppointment(a, appointment.date));
  const serving = active.find(a => a.status === 'consulting');
  const waitingAhead = active.filter(a => a.id !== appointment.id && a.status !== 'consulting' && queueOrder(a,appointment)<0);
  const mins = consultationMinutes(duration);
  const servingRemaining = serving && serving.id !== appointment.id
    ? Math.max(0, mins - (serving.consultationStartTime ? (now.getTime() - serving.consultationStartTime) / 60000 : 0)) : 0;
  const parsedDelay = delayStartedAt ? Date.parse(delayStartedAt) : NaN;
  const delayRemaining = paused ? Math.max(0, delayMinutes - (Number.isFinite(parsedDelay) ? (now.getTime() - parsedDelay) / 60000 : 0)) : 0;
  const scheduledTime=(a: Appointment) => {
    const start=a.time.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if(!start) return now.getTime();
    let hour=Number(start[1]);
    if(start[3]) hour=hour%12+(start[3].toUpperCase()==='PM'?12:0);
    const parsed=Date.parse(`${a.date}T${String(hour).padStart(2,'0')}:${start[2]}:00+06:00`);
    return Number.isFinite(parsed)?parsed:now.getTime();
  };
  const isMyTurn = serving?.id === appointment.id;
  const sessionStart=serving?now.getTime():Math.min(scheduledTime(appointment),...active.map(scheduledTime));
  let cursor=Math.max(now.getTime(),sessionStart)+ (servingRemaining+delayRemaining)*60000;
  for(const ahead of [...waitingAhead].sort(queueOrder)) cursor=Math.max(cursor,scheduledTime(ahead))+mins*60000;
  const estimatedTime=new Date(isMyTurn?now.getTime():Math.max(cursor,scheduledTime(appointment)));
  return { patientsAhead: isMyTurn ? 0 : waitingAhead.length + (serving && serving.id !== appointment.id ? 1 : 0), estimatedTime,
    waitTimeMinutes: Math.max(0, Math.ceil((estimatedTime.getTime() - now.getTime()) / 60000)),
    arrivalTime: new Date(Math.max(now.getTime(), estimatedTime.getTime() - 15 * 60000)),
    servingToken: serving?.serialNumber ?? 0, totalToday: queue.filter(a => a.status !== 'cancelled' && a.status !== 'expired').length, queue };
}

export const appointmentsForSession=(appointments:Appointment[],doctorId:string,chamberId:string,date:string)=>appointments.filter(a=>a.doctorId===doctorId && a.hospitalId===chamberId && a.date===date);
