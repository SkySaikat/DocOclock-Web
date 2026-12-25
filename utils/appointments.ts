import type { Appointment } from '../types';

export const ACTIVE_STATUSES = ['waiting', 'consulting', 'late'] as const;
export const isActiveStatus = (status: string) => ACTIVE_STATUSES.some(s => s === status);
export function clinicDate(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export function effectiveStatus(status: string, date: string, today = clinicDate(), expiresAt?: string | null, now = Date.now()): Appointment['status'] {
  return (['waiting','late'].includes(status) && (date < today || (!!expiresAt && Date.parse(expiresAt)<=now)) ? 'expired' : status) as Appointment['status'];
}
/** Pending and late-payment credited holds never became confirmed visits. */
export const isConfirmedAppointment = (a: Pick<Appointment, 'paymentPending' | 'serialFeeStatus' | 'isReserved'>) =>
  !a.isReserved && !a.paymentPending && !['pending','refunded'].includes(a.serialFeeStatus ?? 'legacy');
export function appointmentLifecycle(status: string, date: string, serialFeeStatus?: string, expiresAt?: string | null, checkoutExpiresAt?: string | null, now = Date.now()) {
  const deadlines = [expiresAt, serialFeeStatus === 'pending' ? checkoutExpiresAt : null].filter((value): value is string => !!value);
  const deadline = deadlines.sort((a,b)=>Date.parse(a)-Date.parse(b))[0];
  const currentStatus = effectiveStatus(status,date,clinicDate(new Date(now)),deadline,now);
  return {status:currentStatus,paymentPending:serialFeeStatus === 'pending' && ['waiting','late'].includes(currentStatus)};
}
export function isLiveAppointment(a: Pick<Appointment, 'status' | 'date' | 'isVisibleToPatient' | 'paymentPending' | 'serialFeeStatus' | 'isReserved'>, today = clinicDate()) {
  return isConfirmedAppointment(a) && a.date === today && isActiveStatus(a.status) && a.isVisibleToPatient !== false;
}
export function doctorDisplayName(name: string) {
  const plain=name.replace(/^(?:dr\.?\s*)+/i, '').trim();
  return `Dr. ${plain===plain.toLowerCase()?plain.replace(/\b[a-z]/g,c=>c.toUpperCase()):plain}`;
}
export function consultationMinutes(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 && n <= 180 ? n : 15;
}
export const queueOrder=(a: Pick<Appointment,'serialNumber'|'queuePosition'>, b: Pick<Appointment,'serialNumber'|'queuePosition'>) =>
  (a.queuePosition ?? a.serialNumber)-(b.queuePosition ?? b.serialNumber) || a.serialNumber-b.serialNumber;
/** Ahead means waiting patients only. The person currently consulting is shown separately. */
export function queueEstimate({ appointment, queue, now = new Date(), duration = 15, delayMinutes = 0, delayStartedAt, paused = false }:
  { appointment: Appointment; queue: Appointment[]; now?: Date; duration?: number; delayMinutes?: number; delayStartedAt?: string | null; paused?: boolean }) {
  if (!isLiveAppointment(appointment, clinicDate(now))) return null;
  const active=queue.filter(a=>a.doctorId===appointment.doctorId && a.hospitalId===appointment.hospitalId && !a.isReserved && isLiveAppointment(a,appointment.date));
  const serving=active.find(a=>a.status==='consulting');
  const isMyTurn=serving?.id===appointment.id;
  const patientsAhead=isMyTurn?0:active.filter(a=>a.id!==appointment.id && a.status!=='consulting' && queueOrder(a,appointment)<0).length;
  const start=delayStartedAt?Date.parse(delayStartedAt):NaN;
  const delay=paused?Math.max(0,delayMinutes-(Number.isFinite(start)?(now.getTime()-start)/60000:0)):0;
  const waitTimeMinutes=isMyTurn?0:Math.ceil(patientsAhead*consultationMinutes(duration)+delay);
  const estimatedTime=new Date(now.getTime()+waitTimeMinutes*60000);
  return {patientsAhead,estimatedTime,waitTimeMinutes,arrivalTime:new Date(Math.max(now.getTime(),estimatedTime.getTime()-15*60000)),servingToken:serving?.serialNumber ?? 0,totalToday:queue.filter(a=>a.doctorId===appointment.doctorId && a.hospitalId===appointment.hospitalId && a.date===appointment.date && isConfirmedAppointment(a) && !['cancelled','expired','no_show'].includes(a.status)).length,queue};
}

export const appointmentsForSession=(appointments:Appointment[],doctorId:string,chamberId:string,date:string)=>appointments.filter(a=>isConfirmedAppointment(a) && a.doctorId===doctorId && a.hospitalId===chamberId && a.date===date);
