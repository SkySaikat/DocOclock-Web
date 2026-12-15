import {clinicDate} from './appointments';
export const notificationText=(text:string)=>text.replace(/\b(?:Dr\.?\s+){2,}/gi,'Dr. ');
export function notificationTime(value:string,now=new Date()):string {
  const date=new Date(value);if(!Number.isFinite(date.getTime()))return 'Date unavailable';
  const diff=now.getTime()-date.getTime();
  if(diff< -60000)return date.toLocaleString('en-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'});
  const mins=Math.max(0,Math.floor(diff/60000));
  if(mins<1)return 'Just now';
  if(mins<60)return `${mins}m ago`;
  const calendarDays=Math.round((Date.parse(clinicDate(now))-Date.parse(clinicDate(date)))/86400000);
  if(calendarDays===0)return `${Math.floor(mins/60)}h ago`;
  if(calendarDays===1)return 'Yesterday';
  return date.toLocaleDateString('en-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',year:'numeric'});
}
