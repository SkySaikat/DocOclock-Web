import {isConfirmedAppointment} from './appointments';
import type {Appointment} from '../types';

/**
 * Booking-source category for one appointment. Categories are mutually
 * exclusive: every visit lands in exactly one of online / phone / walk-in.
 *
 * `bookingSource` is authoritative when present. Phone bookings are created
 * through the same manual-registry path as walk-ins and carry a synthetic
 * `walk-in-…` patient ID, so the patient-ID prefix must never override an
 * explicit source — it is only a fallback for legacy rows that predate the
 * `bookingSource` field.
 */
function bookingCategory(a: Appointment): 'online' | 'phone' | 'walkIn' {
 if (a.bookingSource === 'phone') return 'phone';
 if (a.bookingSource === 'walk_in') return 'walkIn';
 if (a.bookingSource === 'online') return 'online';
 return a.patientId.startsWith('walk-in-') ? 'walkIn' : 'online';
}

/** Consultation money is independent of online serial fees and assistant earnings. */
export function appointmentAnalytics(rows:Appointment[]) {
 const visits=rows.filter(a=>isConfirmedAppointment(a) && a.cancelledBy!=='rescheduled');
 const booked=visits.filter(a=>!['cancelled','expired','no_show'].includes(a.status));
 const completions=visits.filter(a=>a.status==='completed');
 // Money is only settled once the consultation actually happened: a paid
 // cancelled/expired/no-show row is not collected revenue, and a future
 // waiting row is not yet money owed.
 const collected=completions.filter(a=>a.paymentStatus==='paid').reduce((sum,a)=>sum+(a.fee || 0),0);
 const uncollected=completions.filter(a=>a.paymentStatus!=='paid').reduce((sum,a)=>sum+(a.fee || 0),0);
 const hours=new Map<number,number>();
 const durations:number[]=[];
 for(const a of completions){
  if(a.consultationEndTime){const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Dhaka',hour:'2-digit',hourCycle:'h23'}).format(new Date(a.consultationEndTime)));hours.set(hour,(hours.get(hour)||0)+1);}
  if(a.consultationStartTime && a.consultationEndTime && a.consultationEndTime>=a.consultationStartTime)durations.push((a.consultationEndTime-a.consultationStartTime)/60000);
 }
 const categories=visits.map(bookingCategory);
 return {collected,uncollected,bookedFees:booked.reduce((sum,a)=>sum+(a.fee||0),0),completed:completions.length,
  averageConsultMinutes:durations.length?durations.reduce((sum,n)=>sum+n,0)/durations.length:null,
  completionHours:[...hours].sort((a,b)=>a[0]-b[0]).map(([hour,value])=>({label:`${hour%12||12} ${hour>=12?'PM':'AM'}`,value,sortKey:hour})),
  // online + phone + walkIn always sums to visits.length.
  online:categories.filter(c=>c==='online').length,
  walkIn:categories.filter(c=>c==='walkIn').length,
  phone:categories.filter(c=>c==='phone').length,
  noShow:visits.filter(a=>a.status==='no_show').length,expired:visits.filter(a=>a.status==='expired').length};
}
