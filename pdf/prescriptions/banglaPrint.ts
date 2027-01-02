import type { PrescriptionData } from './types';

/**
 * Bangla prescription output (audit finding 6).
 *
 * Choice: print-from-screen fallback instead of embedding a font in jsPDF.
 * There is no Bangla font in the repo, and jsPDF does no complex-text
 * shaping: even with an embedded Bengali TTF, conjuncts and vowel-sign
 * reordering (e.g. ি) render in the wrong order, which is how the current
 * PDFs turn Bangla into garbage. The browser shapes Bangla correctly with
 * system fonts, so when Bangla is detected we open a clean print view and
 * let the user print or "Save as PDF" from there. No binary is added.
 */

// Bengali block U+0980–U+09FF (includes digits ০-৯ and the taka sign ৳).
const BANGLA_RE = /[\u0980-\u09FF]/;

export function containsBangla(text: string | undefined | null): boolean {
  return !!text && BANGLA_RE.test(text);
}

/** True when any rendered field needs the print fallback instead of jsPDF. */
export function prescriptionNeedsBanglaPrint(data: PrescriptionData): boolean {
  const fields: (string | undefined)[] = [
    data.doctorName, data.doctorDegrees, data.doctorSpecialty, data.hospitalName,
    data.hospitalAddress, data.patientName, data.patientAge, data.patientGender,
    data.diagnosis, data.clinicalFindings, data.testsRecommended, data.advice,
    ...data.medicines.flatMap(m => [m.name, m.strength, m.route, m.dosage, m.duration, m.instructions]),
  ];
  return fields.some(containsBangla);
}

export function escapeHtml(text: string | undefined | null): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function lines(text: string | undefined): string {
  if (!text) return '';
  return text.split('\n').filter(l => l.trim()).map(l => `<li>${escapeHtml(l)}</li>`).join('');
}

/** Standalone print document; every interpolated value is escaped. */
export function buildBanglaPrintHtml(data: PrescriptionData): string {
  const medicines = data.medicines.map((med, i) => {
    const title = [med.name, med.strength, med.route ? `(${med.route})` : '']
      .filter(Boolean).join(' ');
    return `<li><strong>${i + 1}. ${escapeHtml(title)}</strong>
      <div>${escapeHtml(med.dosage)} · ${escapeHtml(med.duration)}${med.instructions ? ` · ${escapeHtml(med.instructions)}` : ''}</div></li>`;
  }).join('');
  const section = (title: string, body: string) =>
    body ? `<section><h2>${escapeHtml(title)}</h2>${body}</section>` : '';
  return `<!doctype html>
<html lang="bn"><head><meta charset="utf-8">
<title>Prescription — ${escapeHtml(data.patientName)}</title>
<style>
  body{font-family:"Noto Sans Bengali","Hind Siliguri","SolaimanLipi",sans-serif;color:#0f172a;margin:32px;line-height:1.6}
  header{border-bottom:2px solid #2563eb;padding-bottom:12px;margin-bottom:16px}
  h1{font-size:20px;margin:0} h2{font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#2563eb;margin:20px 0 6px}
  .meta{display:flex;gap:24px;flex-wrap:wrap;border-bottom:1px solid #e2e8f0;padding-bottom:10px}
  ol.meds{padding-left:20px} ol.meds li{margin-bottom:12px}
  footer{margin-top:40px;color:#64748b;font-size:12px}
  @media print{body{margin:12mm}}
</style></head><body>
<header>
  <h1>${escapeHtml(data.hospitalName || 'DocOclock')}</h1>
  ${data.hospitalAddress ? `<div>${escapeHtml(data.hospitalAddress)}</div>` : ''}
  <div><strong>${escapeHtml(data.doctorName)}</strong>${data.doctorDegrees ? ` · ${escapeHtml(data.doctorDegrees)}` : ''}</div>
  <div>${escapeHtml(data.doctorSpecialty)}${data.doctorBmdc ? ` · BMDC: ${escapeHtml(data.doctorBmdc)}` : ''}${data.doctorPhone ? ` · ${escapeHtml(data.doctorPhone)}` : ''}</div>
</header>
<div class="meta">
  <span>Patient: <strong>${escapeHtml(data.patientName)}</strong></span>
  <span>Age/Sex: ${escapeHtml(data.patientAge)} / ${escapeHtml(data.patientGender)}</span>
  <span>Date: ${escapeHtml(data.date)}</span>
</div>
${section('Diagnosis', data.diagnosis ? `<p>${escapeHtml(data.diagnosis)}</p>` : '')}
${section('Clinical findings', lines(data.clinicalFindings) ? `<ul>${lines(data.clinicalFindings)}</ul>` : '')}
${section('Tests recommended', lines(data.testsRecommended) ? `<ol>${lines(data.testsRecommended)}</ol>` : '')}
<section><h2>Medicines</h2><ol class="meds">${medicines || '<li>—</li>'}</ol></section>
${section('Advice', data.advice ? `<p>${escapeHtml(data.advice)}</p>` : '')}
${data.followUpDate ? `<p>Next visit: ${escapeHtml(data.followUpDate)}</p>` : ''}
<footer>Doctor's signature ______________________</footer>
</body></html>`;
}

/**
 * Open the print view. Returns false when the popup was blocked so callers
 * can tell the user instead of silently producing a garbled PDF.
 */
export function openBanglaPrintWindow(
  data: PrescriptionData,
  openWindow: (url: string, target: string) => Window | null =
    (url, target) => (typeof window !== 'undefined' ? window.open(url, target) : null),
): boolean {
  const win = openWindow('', '_blank');
  if (!win) return false;
  win.document.open();
  win.document.write(buildBanglaPrintHtml(data));
  win.document.close();
  win.focus();
  // Give the browser a tick to shape/layout before printing.
  setTimeout(() => { try { win.print(); } catch { /* user can print manually */ } }, 300);
  return true;
}
