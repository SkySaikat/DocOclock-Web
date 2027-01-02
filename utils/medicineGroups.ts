import type {MedicineAlert} from '../types';

/** Morning / noon / night slot indexes used across the tracker. */
export type DoseSlot = 0 | 1 | 2;
export const DOSE_SLOTS: DoseSlot[] = [0, 1, 2];

/**
 * Day a dose belongs to. Night runs until 04:00, so a dose taken at 00:10 is
 * last evening's. Device time, to match the tracker's morning/noon/night.
 */
export function doseDate(now = Date.now()): string {
  const d = new Date(now - 4 * 3600000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Numeric amount for one dose token. Prescriptions store halves as '½' /
 * '1½'; manual entries may store '0.5'. Number('½') is NaN, which used to
 * render half tablets as 0 pills (audit finding 7).
 */
export function doseAmount(token: string | number | undefined | null): number {
  if (typeof token === 'number') return Number.isFinite(token) ? token : 0;
  const text = String(token ?? '').trim();
  if (!text) return 0;
  const normalized = text.replace(/½/g, '.5').replace(/¼/g, '.25').replace(/¾/g, '.75');
  const value = Number(normalized.startsWith('.') ? `0${normalized}` : normalized);
  return Number.isFinite(value) ? value : 0;
}

export function doseAtSlot(dosage: string, slot: DoseSlot): number {
  return doseAmount((dosage || '').split('+')[slot]);
}

/** "0.5 pill" / "1 pill" / "1.5 pills" — halves stay visible, never 0. */
export function formatPillCount(amount: number): string {
  const text = Number.isInteger(amount) ? String(amount) : String(Math.round(amount * 100) / 100);
  return `${text} pill${amount > 1 ? 's' : ''}`;
}

/**
 * Per time-of-day taken state (audit finding 7: ticking morning used to mark
 * the whole day, including night, done).
 *
 * Storage map keys: `${alertId}:${date}:${slot}` for new writes. The legacy
 * `${alertId}:${date}` key meant "whole day taken" and is still honoured on
 * read; the first per-slot write materialises it into explicit slot keys so
 * unticking one slot does not resurrect the others.
 */
export type TakenMap = Record<string, boolean>;

export function takenSlots(map: TakenMap, alertId: string, date: string): [boolean, boolean, boolean] {
  const legacy = !!map[`${alertId}:${date}`];
  return DOSE_SLOTS.map(slot => {
    const value = map[`${alertId}:${date}:${slot}`];
    return value === undefined ? legacy : !!value;
  }) as [boolean, boolean, boolean];
}

/** True only when every scheduled (non-zero) slot for the day is taken. */
export function allScheduledTaken(map: TakenMap, alertId: string, date: string, dosage: string): boolean {
  const slots = takenSlots(map, alertId, date);
  const scheduled = DOSE_SLOTS.filter(slot => doseAtSlot(dosage, slot) > 0);
  return scheduled.length > 0 && scheduled.every(slot => slots[slot]);
}

export function setTakenSlot(
  map: TakenMap,
  alertId: string,
  date: string,
  slot: DoseSlot,
  completed?: boolean,
): TakenMap {
  const next = { ...map };
  const current = takenSlots(map, alertId, date);
  // Materialise the legacy whole-day flag before changing a single slot.
  DOSE_SLOTS.forEach(s => { next[`${alertId}:${date}:${s}`] = current[s]; });
  delete next[`${alertId}:${date}`];
  next[`${alertId}:${date}:${slot}`] = completed ?? !current[slot];
  return next;
}

/** Group identical reminder entries without changing or deleting prescription records. */
export function groupMedicineAlerts(alerts:MedicineAlert[]) {
 const groups=new Map<string,MedicineAlert & {sourceIds:string[]}>();
 for(const a of alerts){
  // Patient name is part of the identity: a child's pills must never merge
  // into the parent's identical-looking entry (audit finding 7).
  const key=JSON.stringify([a.patientId,(a.patientName || '').trim().toLowerCase(),a.doctorId,a.medicineName.trim().replace(/\s+/g,' ').toLowerCase(),(a.strength || '').trim().toLowerCase(),(a.route || '').trim().toLowerCase(),a.dosage.replace(/\s+/g,''),a.startDate?.slice(0,10),a.durationDays,(a.instruction || a.beforeAfterMeal || '').trim().toLowerCase()]);
  const previous=groups.get(key);
  if(previous){
    previous.sourceIds.push(a.id);
    previous.completed=previous.completed && a.completed;
    if(previous.completedSlots && a.completedSlots){
      previous.completedSlots=previous.completedSlots.map((done,i)=>done && !!a.completedSlots![i]) as [boolean,boolean,boolean];
    }
  }
  else groups.set(key,{...a,sourceIds:[a.id]});
 }
 return [...groups.values()];
}

export function medicineDaysLeft(startDate:string,durationDays:number,today:string):number {
 const start=Date.parse(`${startDate?.slice(0,10)}T00:00:00Z`),current=Date.parse(`${today}T00:00:00Z`);
 if(!Number.isFinite(start)||!Number.isFinite(current)||current<start)return 0;
 return Math.max(0,Math.floor(Number(durationDays))-Math.floor((current-start)/86400000));
}
