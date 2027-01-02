import { describe, it, expect } from 'vitest';
import {
  deriveBeforeAfterMeal, instructionLabel, formatMedicineName,
  toPrescriptionMedicineRecord, mapPrescriptionMedicineRow,
  makeLocalMedicine, leavingPrescriptionPage,
} from '../utils/prescriptionMedicine';
import {
  doseAmount, doseAtSlot, formatPillCount, takenSlots,
  allScheduledTaken, setTakenSlot, groupMedicineAlerts,
} from '../utils/medicineGroups';
import {
  containsBangla, prescriptionNeedsBanglaPrint, buildBanglaPrintHtml, openBanglaPrintWindow,
} from '../pdf/prescriptions/banglaPrint';
import { generateModernPDF } from '../pdf/prescriptions';
import type { MedicineAlert, PrescriptionMedicine } from '../types';

const editorMed = (instruction: string): PrescriptionMedicine => ({
  medicine: { id: 'm1', brandName: 'Napa', genericName: 'Paracetamol', type: 'Analgesic', strength: '500mg', company: 'Beximco', route: 'Tablet' },
  morningDose: '½', noonDose: '0', nightDose: '1', duration: '7', instruction,
});

describe('finding 3: strength and route are saved with the brand', () => {
  it('editor selection -> persisted record keeps brand+strength+route', () => {
    const record = toPrescriptionMedicineRecord(editorMed('After meal'), '2027-01-02');
    expect(record).toMatchObject({ name: 'Napa', strength: '500mg', route: 'Tablet', dosage: '½+0+1' });
  });
  it('DB row -> record keeps strength/route; pre-migration rows still map', () => {
    expect(mapPrescriptionMedicineRow({ name: 'Napa', strength: '500mg', route: 'Tablet', dosage: '1+0+1', duration_days: 7, before_after_meal: 'after', instruction: 'Empty stomach', start_date: '2027-01-02' }))
      .toMatchObject({ strength: '500mg', route: 'Tablet', instruction: 'Empty stomach' });
    expect(mapPrescriptionMedicineRow({ name: 'Napa', dosage: '1+0+1', duration_days: 7, before_after_meal: 'before', start_date: '2027-01-02' }))
      .toMatchObject({ name: 'Napa', instruction: 'Before meal', beforeAfterMeal: 'before' });
  });
  it('display name appends strength/route once', () => {
    expect(formatMedicineName({ name: 'Napa', strength: '500mg', route: 'Tablet' })).toBe('Napa 500mg (Tablet)');
    expect(formatMedicineName({ name: 'Napa 500mg', strength: '500mg', route: 'Tablet' })).toBe('Napa 500mg (Tablet)');
    expect(formatMedicineName({ name: 'Napa' })).toBe('Napa');
  });
  it('PDF text contains strength, route and exact instruction', () => {
    const doc = generateModernPDF({
      doctorName: 'QA Doctor', doctorDegrees: 'MBBS', doctorSpecialty: 'General', doctorBmdc: 'QA',
      patientName: 'QA Patient', patientAge: '30', patientGender: 'Other', date: '02/01/2027',
      medicines: [{ name: 'Napa', strength: '500mg', route: 'Tablet', dosage: '½+0+1', duration: '7 Days', instructions: 'Empty stomach' }],
    });
    const pdf = doc.output();
    // Parentheses are escaped in the PDF content stream.
    expect(pdf).toContain('Napa 500mg');
    expect(pdf).toContain('Tablet');
    expect(pdf).toContain('Empty stomach');
  });
});

describe('finding 4: exact food instruction, legacy values still read', () => {
  it.each(['Empty stomach', 'With water', 'Before meal', 'After meal'])(
    'saves %s verbatim instead of collapsing to after', (instruction) => {
      const record = toPrescriptionMedicineRecord(editorMed(instruction), '2027-01-02');
      expect(record.instruction).toBe(instruction);
      expect(instructionLabel(record.instruction, record.beforeAfterMeal)).toBe(instruction);
    });
  it('derived legacy flag: only "before" wording maps to before', () => {
    expect(deriveBeforeAfterMeal('Before meal')).toBe('before');
    expect(deriveBeforeAfterMeal('Empty stomach')).toBe('after');
    expect(deriveBeforeAfterMeal('With water')).toBe('after');
  });
  it('old stored values expand to meal wording', () => {
    expect(instructionLabel(undefined, 'before')).toBe('Before meal');
    expect(instructionLabel(undefined, 'after')).toBe('After meal');
    expect(instructionLabel('before')).toBe('Before meal');
    expect(instructionLabel('after')).toBe('After meal');
  });
});

describe('finding 5: stale prescription patient', () => {
  it('leaving the prescription page clears the bound patient; entering does not', () => {
    expect(leavingPrescriptionPage('/doctor/prescription', '/doctor/serial-manager')).toBe(true);
    expect(leavingPrescriptionPage('/doctor/prescription', '/doctor/dashboard')).toBe(true);
    expect(leavingPrescriptionPage('/doctor/prescription', '/doctor/prescription')).toBe(false);
    expect(leavingPrescriptionPage('/doctor/serial-manager', '/doctor/prescription')).toBe(false);
  });
});

describe('finding 6: Bangla print fallback instead of garbled jsPDF', () => {
  const bangla = {
    doctorName: 'ডা. রহিম', doctorDegrees: 'MBBS', doctorSpecialty: 'General', doctorBmdc: 'QA',
    patientName: 'করিম উদ্দিন', patientAge: '৩০', patientGender: 'Male', date: '02/01/2027',
    diagnosis: 'জ্বর', advice: 'প্রচুর পানি পান করুন',
    medicines: [{ name: 'নাপা', strength: '500mg', route: 'Tablet', dosage: '1+0+1', duration: '7 Days', instructions: 'খাবারের পরে' }],
  };
  it('detects Bangla anywhere in the rendered fields', () => {
    expect(containsBangla('জ্বর')).toBe(true);
    expect(containsBangla('Fever 100F')).toBe(false);
    expect(prescriptionNeedsBanglaPrint(bangla)).toBe(true);
    expect(prescriptionNeedsBanglaPrint({ ...bangla, doctorName: 'Dr Rahim', patientName: 'Karim', patientAge: '30', diagnosis: 'Fever', advice: 'Rest', medicines: [{ name: 'Napa', dosage: '1+0+1', duration: '7 Days', instructions: 'After meal' }] })).toBe(false);
    // Bangla only in advice still triggers the fallback.
    expect(prescriptionNeedsBanglaPrint({ ...bangla, doctorName: 'Dr Rahim', patientName: 'Karim', patientAge: '30', diagnosis: 'Fever', medicines: [{ name: 'Napa', dosage: '1+0+1', duration: '7 Days' }] })).toBe(true);
  });
  it('print HTML carries the Bangla text intact and escapes markup', () => {
    const html = buildBanglaPrintHtml({ ...bangla, advice: '<script>alert(1)</script> পানি' });
    expect(html).toContain('করিম উদ্দিন');
    expect(html).toContain('খাবারের পরে');
    expect(html).toContain('নাপা 500mg (Tablet)');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });
  it('reports a blocked popup instead of falling back to garbage', () => {
    expect(openBanglaPrintWindow(bangla, () => null)).toBe(false);
    const written: string[] = [];
    const fakeWindow: any = {
      document: { open() {}, write(h: string) { written.push(h); }, close() {} },
      focus() {}, print() {},
    };
    expect(openBanglaPrintWindow(bangla, () => fakeWindow)).toBe(true);
    expect(written.join('')).toContain('জ্বর');
  });
});

describe('finding 7: per-slot tracker, named child pills, halves', () => {
  const date = '2027-01-02';
  it('ticking morning does not mark night done', () => {
    let map = setTakenSlot({}, 'a1', date, 0, true);
    expect(takenSlots(map, 'a1', date)).toEqual([true, false, false]);
    expect(allScheduledTaken(map, 'a1', date, '1+0+1')).toBe(false);
    map = setTakenSlot(map, 'a1', date, 2, true);
    expect(takenSlots(map, 'a1', date)).toEqual([true, false, true]);
    expect(allScheduledTaken(map, 'a1', date, '1+0+1')).toBe(true);
    // Unticking morning leaves night taken.
    map = setTakenSlot(map, 'a1', date, 0, false);
    expect(takenSlots(map, 'a1', date)).toEqual([false, false, true]);
  });
  it('legacy whole-day flag reads as all slots, then materialises per slot', () => {
    const legacy = { [`a1:${date}`]: true };
    expect(takenSlots(legacy, 'a1', date)).toEqual([true, true, true]);
    const next = setTakenSlot(legacy, 'a1', date, 0, false);
    expect(takenSlots(next, 'a1', date)).toEqual([false, true, true]);
    expect(next[`a1:${date}`]).toBeUndefined();
  });
  it('half tablets count as 0.5, never 0', () => {
    expect(doseAmount('½')).toBe(0.5);
    expect(doseAmount('1½')).toBe(1.5);
    expect(doseAmount('0.5')).toBe(0.5);
    expect(doseAtSlot('½+0+1', 0)).toBe(0.5);
    expect(formatPillCount(0.5)).toBe('0.5 pill');
    expect(formatPillCount(1)).toBe('1 pill');
    expect(formatPillCount(1.5)).toBe('1.5 pills');
  });
  it('child pills do not merge into the parent entry and keep the name', () => {
    const base: MedicineAlert = {
      id: 'a1', patientId: 'parent-account', patientName: 'Parent', appointmentId: 'x',
      doctorId: 'd1', medicineName: 'Napa', strength: '500mg', route: 'Tablet',
      dosage: '1+0+1', startDate: date, durationDays: 7, completed: false,
      completedSlots: [true, false, false], instruction: 'After meal',
    };
    const child: MedicineAlert = { ...base, id: 'a2', patientName: 'Child', completedSlots: [false, false, false] };
    const grouped = groupMedicineAlerts([base, child]);
    expect(grouped).toHaveLength(2);
    expect(grouped.map(g => g.patientName).sort()).toEqual(['Child', 'Parent']);
    // Same patient + same instructions still groups, slot state ANDed.
    const dupe: MedicineAlert = { ...base, id: 'a3', completedSlots: [true, false, true] };
    const merged = groupMedicineAlerts([base, dupe]);
    expect(merged).toHaveLength(1);
    expect(merged[0].sourceIds).toEqual(['a1', 'a3']);
    expect(merged[0].completedSlots).toEqual([true, false, false]);
  });
});

describe('finding 15: unlisted medicine is prescription-local', () => {
  it('builds a local medicine carrying strength/route, no catalog identity', () => {
    const med = makeLocalMedicine(
      { name: '  Custom Syrup ', generic_name: 'X', category: 'General', form: 'Syrup', strength: '100ml', manufacturer: 'Local' },
      'local-test',
    );
    expect(med).toMatchObject({ id: 'local-test', brandName: 'Custom Syrup', strength: '100ml', route: 'Syrup' });
    expect(makeLocalMedicine({ name: 'Y', category: 'General', form: 'Tablet' }).id).toMatch(/^local-/);
    // And it persists on the prescription record like any catalog medicine.
    const record = toPrescriptionMedicineRecord(
      { medicine: med, morningDose: '1', noonDose: '0', nightDose: '1', duration: '5', instruction: 'With water' },
      '2027-01-02',
    );
    expect(record).toMatchObject({ name: 'Custom Syrup', strength: '100ml', route: 'Syrup', instruction: 'With water' });
  });
});
