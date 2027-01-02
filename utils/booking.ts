import {getWeekdayNumber} from './date';
import type {PracticeChamber} from '../storage';
export const validPatientPhone=(phone:string)=>/^(?:\+?880|0)1[3-9]\d{8}$/.test(phone.replace(/[ ()-]/g,''));
export const slotHasPassed=(date:string,time:string,now=Date.now())=>Date.parse(`${date}T${time.slice(0,5)}:00+06:00`)<=now;
const minutesOf=(s:string)=>{const [h,m]=s.split(':').map(Number);return h*60+m;};
/**
 * Overnight sessions (e.g. 20:00-02:00) end the next calendar day. Treating
 * end<=start as same-day made them unbookable in the app: zero slots, zero
 * capacity, walk-ins never open (PR 1 audit, smaller items). Server RPCs
 * mirror this in migration 202701010006.
 */
export const sessionMinutes=(schedule:{startTime:string;endTime:string})=>{
 const start=minutesOf(schedule.startTime);
 let end=minutesOf(schedule.endTime);
 if(end<=start)end+=24*60;
 return {start,end,duration:end-start};
};
const shiftDate=(date:string,days:number)=>new Date(Date.parse(date+'T12:00:00+06:00')+days*86400000).toISOString().slice(0,10);
export function chamberSlots(chamber:PracticeChamber,date:string,now=Date.now()) {
 const schedule=chamber.schedule.find(s=>Number(s.day)===getWeekdayNumber(date));
 if(!schedule)return [];
 const duration=chamber.consultationDurationMinutes || 0;
 if(duration<=0)return [];
 const {start,end}=sessionMinutes(schedule);
 const count=Math.max(0,Math.min(chamber.dailyBookingLimit,schedule.dailyLimit,Math.floor((end-start)/duration)));
 return Array.from({length:count},(_,i)=>{const m=start+i*duration;const wrapped=m%(24*60);const time=`${String(Math.floor(wrapped/60)).padStart(2,'0')}:${String(wrapped%60).padStart(2,'0')}`;return {serial:i+1,time,elapsed:slotHasPassed(m>=24*60?shiftDate(date,1):date,time,now)};});
}

export function walkInHours(chamber:PracticeChamber|undefined,date:string,now=Date.now()) {
 const schedule=chamber?.schedule.find(s=>Number(s.day)===getWeekdayNumber(date));
 // Early-morning tail of yesterday's overnight session is still open even
 // though today's session has not started (or does not exist).
 const yesterday=shiftDate(date,-1);
 const prev=chamber?.schedule.find(s=>Number(s.day)===getWeekdayNumber(yesterday));
 if(prev && minutesOf(prev.endTime)<=minutesOf(prev.startTime)
   && slotHasPassed(yesterday,prev.startTime,now) && !slotHasPassed(date,prev.endTime,now))
  return {open:true,message:`Walk-ins are accepted during chamber hours: ${prev.startTime}–${prev.endTime} (Bangladesh time).`};
 if(!schedule)return {open:false,message:'No chamber session is scheduled today.'};
 const overnight=minutesOf(schedule.endTime)<=minutesOf(schedule.startTime);
 const open=slotHasPassed(date,schedule.startTime,now) && !slotHasPassed(overnight?shiftDate(date,1):date,schedule.endTime,now);
 return {open,message:`Walk-ins are accepted during chamber hours: ${schedule.startTime}–${schedule.endTime} (Bangladesh time).`};
}

/** Capacity is independent of a patient's choice of time; the server allocates in booking order. */
export function sessionBookingCapacity(chamber:PracticeChamber,date:string) {
 const schedule=chamber.schedule.find(s=>Number(s.day)===getWeekdayNumber(date));
 if(!schedule)return 0;
 const duration=chamber.consultationDurationMinutes || 0;
 return Math.max(0,Math.min(chamber.dailyBookingLimit,schedule.dailyLimit,duration>0?Math.floor(sessionMinutes(schedule).duration/duration):Infinity));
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
