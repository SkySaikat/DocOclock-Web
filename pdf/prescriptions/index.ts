/**
 * DocOclock Prescription PDF Generator
 * 
 * 3 Templates available:
 *   • classic  — Traditional, formal style with serif-like fonts and ℞ symbol
 *   • modern   — Gradient header, card-based layout, blue accent color
 *   • minimal  — Two-column clinical layout, dark patient strip, minimal typography
 * 
 * Usage:
 *   import { downloadPrescriptionPDF } from './pdf/prescriptions';
 *   downloadPrescriptionPDF(prescriptionData, 'modern');
 */

export type { PrescriptionData, PrescriptionTemplate } from './types';
import { PrescriptionData, PrescriptionTemplate } from './types';

import { generateClassicPDF } from './classicPDF';
import { generateModernPDF } from './modernPDF';
import { generateMinimalPDF } from './minimalPDF';

export { generateClassicPDF } from './classicPDF';
export { generateModernPDF } from './modernPDF';
export { generateMinimalPDF } from './minimalPDF';
export { containsBangla, prescriptionNeedsBanglaPrint, buildBanglaPrintHtml, openBanglaPrintWindow } from './banglaPrint';
import { prescriptionNeedsBanglaPrint, openBanglaPrintWindow } from './banglaPrint';

/** Preserve all clinical text on a wrapped continuation sheet when the record needs one. */
function appendClinicalNotes(doc:ReturnType<typeof generateModernPDF>,data:PrescriptionData){
 if(!data.clinicalFindings && !data.testsRecommended && (data.advice?.length || 0)<250 && (data.diagnosis?.length || 0)<100)return;
 doc.addPage();let y=20;const width=doc.internal.pageSize.getWidth(),height=doc.internal.pageSize.getHeight();
 doc.setFont('helvetica','bold');doc.setFontSize(12);doc.setTextColor(30,41,59);doc.text('Clinical record — continued',15,y);y+=9;
 doc.setFontSize(9);doc.text(`${data.patientName} · ${data.date}`,15,y);y+=12;
 for(const [title,value] of [['Diagnosis',data.diagnosis],['Clinical findings',data.clinicalFindings],['Tests recommended',data.testsRecommended],['Advice',data.advice]]){
  if(!value)continue;if(y>height-30){doc.addPage();y=20;}
  doc.setFont('helvetica','bold');doc.text(title,15,y);y+=6;doc.setFont('helvetica','normal');
  for(const line of doc.splitTextToSize(value,width-30)){if(y>height-20){doc.addPage();y=20;}doc.text(line,15,y);y+=5;}y+=6;
 }
}

/**
 * Generate and download a prescription PDF.
 * 
 * @param data - The prescription data to render
 * @param template - Which visual template to use ('classic' | 'modern' | 'minimal')
 * @param filename - Optional custom filename (without extension)
 */
export async function downloadPrescriptionPDF(
  data: PrescriptionData,
  template: PrescriptionTemplate = 'modern',
  filename?: string
): Promise<'pdf' | 'print'> {
  // Bangla: jsPDF cannot shape it (garbage output), so use the browser
  // print view instead — see banglaPrint.ts for the rationale.
  if (prescriptionNeedsBanglaPrint(data)) {
    if (!openBanglaPrintWindow(data)) {
      throw new Error('This prescription contains Bangla text, which needs the print view. Allow pop-ups for this site, then try again and choose "Save as PDF" in the print dialog.');
    }
    return 'print';
  }
  let doc;

  switch (template) {
    case 'classic':
      doc = generateClassicPDF(data);
      break;
    case 'modern':
      doc = generateModernPDF(data);
      break;
    case 'minimal':
      doc = generateMinimalPDF(data);
      break;
    default:
      doc = generateModernPDF(data);
  }

  appendClinicalNotes(doc,data);
  const safeName = filename || `Rx_${data.patientName.replace(/\s+/g, '_')}_${data.date.replace(/\//g, '-')}`;
  await doc.save(`${safeName.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`, { returnPromise: true });
  return 'pdf';
}

/**
 * Generate a prescription PDF and return as a Blob (for preview or sharing).
 */
export function getPrescriptionPDFBlob(
  data: PrescriptionData,
  template: PrescriptionTemplate = 'modern'
): Blob {
  let doc;

  switch (template) {
    case 'classic':
      doc = generateClassicPDF(data);
      break;
    case 'modern':
      doc = generateModernPDF(data);
      break;
    case 'minimal':
      doc = generateMinimalPDF(data);
      break;
    default:
      doc = generateModernPDF(data);
  }

  appendClinicalNotes(doc,data);
  return doc.output('blob');
}

/**
 * Generate a prescription PDF and return as Data URL (for embedding/previewing).
 */
export function getPrescriptionPDFDataUrl(
  data: PrescriptionData,
  template: PrescriptionTemplate = 'modern'
): string {
  let doc;

  switch (template) {
    case 'classic':
      doc = generateClassicPDF(data);
      break;
    case 'modern':
      doc = generateModernPDF(data);
      break;
    case 'minimal':
      doc = generateMinimalPDF(data);
      break;
    default:
      doc = generateModernPDF(data);
  }

  appendClinicalNotes(doc,data);
  return doc.output('datauristring');
}
