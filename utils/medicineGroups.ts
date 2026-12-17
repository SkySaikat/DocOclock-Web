import type {MedicineAlert} from '../types';
/** Group identical reminder entries without changing or deleting prescription records. */
export function groupMedicineAlerts(alerts:MedicineAlert[]) {
 const groups=new Map<string,MedicineAlert & {sourceIds:string[]}>();
 for(const a of alerts){
  const key=JSON.stringify([a.patientId,a.doctorId,a.medicineName.trim().toLowerCase(),a.dosage.trim(),a.startDate?.slice(0,10),a.durationDays,a.beforeAfterMeal || '']);
  const previous=groups.get(key);
  if(previous){previous.sourceIds.push(a.id);previous.completed=previous.completed && a.completed;}
  else groups.set(key,{...a,sourceIds:[a.id]});
 }
 return [...groups.values()];
}
