import type {MedicineAlert} from '../types';
/** Group identical reminder entries without changing or deleting prescription records. */
export function groupMedicineAlerts(alerts:MedicineAlert[]) {
 const groups=new Map<string,MedicineAlert & {sourceIds:string[]}>();
 for(const a of alerts){
  const key=JSON.stringify([a.patientId,a.doctorId,a.medicineName.trim().replace(/\s+/g,' ').toLowerCase(),a.dosage.replace(/\s+/g,''),a.startDate?.slice(0,10),a.durationDays,(a.beforeAfterMeal || '').trim().toLowerCase()]);
  const previous=groups.get(key);
  if(previous){previous.sourceIds.push(a.id);previous.completed=previous.completed && a.completed;}
  else groups.set(key,{...a,sourceIds:[a.id]});
 }
 return [...groups.values()];
}

export function medicineDaysLeft(startDate:string,durationDays:number,today:string):number {
 const start=Date.parse(`${startDate?.slice(0,10)}T00:00:00Z`),current=Date.parse(`${today}T00:00:00Z`);
 if(!Number.isFinite(start)||!Number.isFinite(current)||current<start)return 0;
 return Math.max(0,Math.floor(Number(durationDays))-Math.floor((current-start)/86400000));
}
