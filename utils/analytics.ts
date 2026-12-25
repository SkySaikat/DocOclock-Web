import {isConfirmedAppointment} from './appointments';
import type {Appointment} from '../types';
/** Consultation money is independent of online serial fees and assistant earnings. */
export function appointmentAnalytics(rows:Appointment[]) {
 const visits=rows.filter(a=>isConfirmedAppointment(a) && a.cancelledBy!=='rescheduled');
 const booked=visits.filter(a=>!['cancelled','expired','no_show'].includes(a.status));
 const collected=visits.filter(a=>a.paymentStatus==='paid').reduce((sum,a)=>sum+(a.fee || 0),0);
 const uncollected=booked.filter(a=>a.paymentStatus!=='paid').reduce((sum,a)=>sum+(a.fee || 0),0);
 const completions=visits.filter(a=>a.status==='completed');
 const hours=new Map<number,number>();
 const durations:number[]=[];
 for(const a of completions){
  if(a.consultationEndTime){const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Dhaka',hour:'2-digit',hourCycle:'h23'}).format(new Date(a.consultationEndTime)));hours.set(hour,(hours.get(hour)||0)+1);}
  if(a.consultationStartTime && a.consultationEndTime && a.consultationEndTime>=a.consultationStartTime)durations.push((a.consultationEndTime-a.consultationStartTime)/60000);
 }
 return {collected,uncollected,bookedFees:booked.reduce((sum,a)=>sum+(a.fee||0),0),completed:completions.length,
  averageConsultMinutes:durations.length?durations.reduce((sum,n)=>sum+n,0)/durations.length:null,
  completionHours:[...hours].sort((a,b)=>a[0]-b[0]).map(([hour,value])=>({label:`${hour%12||12} ${hour>=12?'PM':'AM'}`,value,sortKey:hour})),
  online:visits.filter(a=>a.bookingSource==='online' || (!a.bookingSource && !a.patientId.startsWith('walk-in-'))).length,
  walkIn:visits.filter(a=>a.bookingSource==='walk_in' || a.patientId.startsWith('walk-in-')).length,
  phone:visits.filter(a=>a.bookingSource==='phone').length,
  noShow:visits.filter(a=>a.status==='no_show').length,expired:visits.filter(a=>a.status==='expired').length};
}
