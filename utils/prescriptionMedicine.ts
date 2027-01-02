import type { Medicine, Prescription, PrescriptionMedicine } from '../types';

/**
 * Exact medicine instruction handling (audit findings 3/4).
 *
 * Older records only stored `beforeAfterMeal: 'before' | 'after'`, so any
 * instruction that did not contain "before" (e.g. "Empty stomach",
 * "With water") was silently rewritten to "after meal". New records keep the
 * doctor's exact instruction text in `instruction` and still send the derived
 * `beforeAfterMeal` so older readers/RPCs keep working.
 */
export function deriveBeforeAfterMeal(instruction: string | undefined | null): 'before' | 'after' {
  return (instruction || '').toLowerCase().includes('before') ? 'before' : 'after';
}

/**
 * Display label for a stored instruction. Exact text wins; legacy
 * 'before'/'after' values (old rows, or the derived fallback) expand to the
 * meal wording they always meant.
 */
export function instructionLabel(
  instruction: string | undefined | null,
  beforeAfterMeal?: string | null,
): string {
  const exact = (instruction || '').trim();
  if (exact && exact !== 'before' && exact !== 'after') return exact;
  const legacy = (exact || beforeAfterMeal || '').trim().toLowerCase();
  if (legacy === 'before') return 'Before meal';
  if (legacy === 'after') return 'After meal';
  return exact;
}

/** "Brand 500mg (Tablet)" — strength/route appended once, never duplicated. */
export function formatMedicineName(med: {
  name: string;
  strength?: string | null;
  route?: string | null;
}): string {
  const name = (med.name || '').trim();
  const parts = [name];
  const strength = (med.strength || '').trim();
  if (strength && !name.toLowerCase().includes(strength.toLowerCase())) parts.push(strength);
  const route = (med.route || '').trim();
  if (route && !name.toLowerCase().includes(route.toLowerCase())) parts.push(`(${route})`);
  return parts.filter(Boolean).join(' ');
}

export type PrescriptionMedicineRecord = Prescription['medicines'][number];

/** Editor selection -> persisted record, keeping brand+strength+route+exact instruction. */
export function toPrescriptionMedicineRecord(
  item: PrescriptionMedicine,
  startDate: string,
): PrescriptionMedicineRecord {
  const instruction = (item.instruction || '').trim() || 'After meal';
  return {
    name: item.medicine.brandName,
    strength: (item.medicine.strength || '').trim() || undefined,
    route: (item.medicine.route || '').trim() || undefined,
    dosage: `${item.morningDose}+${item.noonDose}+${item.nightDose}`,
    durationDays: parseInt(item.duration) || 0,
    instruction,
    beforeAfterMeal: deriveBeforeAfterMeal(instruction),
    startDate,
  };
}

/** DB row (snake_case, possibly pre-migration without the new columns) -> record. */
export function mapPrescriptionMedicineRow(m: any): PrescriptionMedicineRecord {
  return {
    name: m.name,
    strength: m.strength || undefined,
    route: m.route || undefined,
    dosage: m.dosage,
    durationDays: m.duration_days,
    instruction: instructionLabel(m.instruction, m.before_after_meal) || undefined,
    beforeAfterMeal: m.before_after_meal === 'before' ? 'before' : 'after',
    startDate: m.start_date,
  };
}

export interface LocalMedicineForm {
  name: string;
  generic_name?: string;
  category: string;
  form: string;
  strength?: string;
  manufacturer?: string;
}

/**
 * Audit finding 15: a doctor's unlisted medicine belongs to this prescription
 * only. The shared catalog write is admin-only and failed for doctors, so the
 * editor builds a local Medicine (never persisted to the catalog); its
 * brand/strength/route are saved on the prescription itself.
 */
export function makeLocalMedicine(form: LocalMedicineForm, id?: string): Medicine {
  return {
    id: id || `local-${crypto.randomUUID()}`,
    brandName: form.name.trim(),
    genericName: (form.generic_name || '').trim(),
    type: form.category || 'General',
    strength: (form.strength || '').trim(),
    company: (form.manufacturer || '').trim(),
    route: form.form || 'Tablet',
  };
}

/**
 * Audit finding 5: leaving the prescription page without saving must drop the
 * bound patient, so the next visit cannot inherit (and overwrite) them.
 */
export function leavingPrescriptionPage(fromPath: string, toPath: string): boolean {
  return fromPath === '/doctor/prescription' && toPath !== '/doctor/prescription';
}
