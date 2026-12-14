import {it,expect} from 'vitest';
import {generateModernPDF,getPrescriptionPDFBlob} from '../pdf/prescriptions';
it('generates a real multi-page PDF with the prescribed medicine and patient details',async()=>{
 const data={doctorName:'QA Doctor',doctorDegrees:'MBBS',doctorSpecialty:'General Medicine',doctorBmdc:'QA-TEST',hospitalName:'QA Chamber',hospitalAddress:'Test address',patientName:'QA Patient',patientAge:'30',patientGender:'Other',date:'14/12/2026',diagnosis:'QA ONLY',advice:'QA ONLY',medicines:Array.from({length:30},(_,i)=>({name:`Test medicine ${i+1}`,dosage:'1+0+1',duration:'7 Days',instructions:'After meal'}))};
 const doc=generateModernPDF(data);
 expect(doc.getNumberOfPages()).toBeGreaterThan(1);
 const pdf=doc.output();expect(pdf.startsWith('%PDF-')).toBe(true);expect(pdf).toContain('QA Patient');expect(pdf).toContain('Test medicine 30');
 const blob=getPrescriptionPDFBlob(data);expect(blob.type).toBe('application/pdf');expect(blob.size).toBeGreaterThan(1000);
});
