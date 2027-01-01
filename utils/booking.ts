import {getWeekdayNumber} from './date';
import type {PracticeChamber} from '../storage';
export const validPatientPhone=(phone:string)=>/^(?:\+?880|0)1[3-9]\d{8}$/.test(phone.replace(/[ ()-]/g,''));
export const slotHasPassed=(date:string,time:string,now=Date.now())=>Date.parse(`${date}T${time.slice(0,5)}:00+06:00`)<=now;
export function chamberSlots(chamber:PracticeChamber,date:string,now=Date.now()) {
 const schedule=chamber.schedule.find(s=>Number(s.day)===getWeekdayNumber(date));
 if(!schedule)return [];
 const duration=chamber.consultationDurationMinutes || 0;
 const minutes=(s:string)=>{const [h,m]=s.split(':').map(Number);return h*60+m;};
 const start=minutes(schedule.startTime),end=minutes(schedule.endTime);
 if(duration<=0)return [];
 const count=Math.max(0,Math.min(chamber.dailyBookingLimit,schedule.dailyLimit,Math.floor((end-start)/duration)));
 return Array.from({length:count},(_,i)=>{const m=start+i*duration;const time=`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;return {serial:i+1,time,elapsed:slotHasPassed(date,time,now)};});
}

export function walkInHours(chamber:PracticeChamber|undefined,date:string,now=Date.now()) {
 const schedule=chamber?.schedule.find(s=>Number(s.day)===getWeekdayNumber(date));
 if(!schedule)return {open:false,message:'No chamber session is scheduled today.'};
 const open=slotHasPassed(date,schedule.startTime,now) && !slotHasPassed(date,schedule.endTime,now);
 return {open,message:`Walk-ins are accepted during chamber hours: ${schedule.startTime}–${schedule.endTime} (Bangladesh time).`};
}

/** Capacity is independent of a patient's choice of time; the server allocates in booking order. */
export function sessionBookingCapacity(chamber:PracticeChamber,date:string) {
 const schedule=chamber.schedule.find(s=>Number(s.day)===getWeekdayNumber(date));
 if(!schedule)return 0;
 const duration=chamber.consultationDurationMinutes || 0;
 const minutes=(time:string)=>{const [h,m]=time.split(':').map(Number);return h*60+m;};
 return Math.max(0,Math.min(chamber.dailyBookingLimit,schedule.dailyLimit,duration>0?Math.floor((minutes(schedule.endTime)-minutes(schedule.startTime))/duration):Infinity));
}

/** Price shown to the patient before confirming an online booking. */
export type FeeQuote={enabled:boolean;method:string;serialFee:number;dueNow:number;consultationFee:number;total:number;freeRemaining:number|null;creditBalance:number|null;freeExpiresAt?:string};
/**
 * True when a freshly fetched quote would charge the patient differently from
 * the quote they reviewed (e.g. free allowance exhausted -> ৳20 due, or a fee
 * amount changed). Allowance counters alone (freeRemaining/creditBalance)
 * moving without changing what this booking costs do not block confirmation.
 */
export function feeQuoteChanged(shown: FeeQuote, fresh: FeeQuote): boolean {
 return shown.enabled!==fresh.enabled || shown.method!==fresh.method || shown.serialFee!==fresh.serialFee
  || shown.dueNow!==fresh.dueNow || shown.consultationFee!==fresh.consultationFee || shown.total!==fresh.total;
}
