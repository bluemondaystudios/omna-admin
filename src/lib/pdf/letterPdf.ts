// A progress or discharge report letter to the referring practitioner. Printed only from the letter's frozen
// snapshot, so a letter always looks as it did when it was written.
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { formatDate } from '../dates';
import { LETTER_KIND_LABELS, salutation, scoreRow, sessionsLine } from '../letters';
import type { LetterKind, LetterSnapshot } from '../types';
import { serviceName, signatureTitle } from '../disciplines';

export interface LetterPdfInput {
  kind: LetterKind;
  letterDate: string;
  snapshot: LetterSnapshot;
  logoDataUrl?: string;
  compress?: boolean;
}

type RGB = [number, number, number];
const INK: RGB = [31, 41, 55];
const BLUE: RGB = [15, 122, 173];
const NAVY: RGB = [28, 43, 58];
const GREY: RGB = [91, 100, 114];
const LINE: RGB = [229, 231, 235];

const PAGE_W = 210;
const PAGE_H = 297;
const M = 20;
const W = PAGE_W - 2 * M;
const BOTTOM = PAGE_H - 24;
const LH = 5.2;

export function buildLetterPdf({ kind, letterDate, snapshot: s, logoDataUrl, compress = true }: LetterPdfInput): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress });
  const patientName = `${s.patient.first_name} ${s.patient.last_name}`;
  doc.setProperties({ title: `${LETTER_KIND_LABELS[kind]}: ${patientName}`, creator: s.practice.practice_name });

  // Letterhead
  let y = 18;
  if (logoDataUrl) doc.addImage(logoDataUrl, 'PNG', M, 10, 18, 18);
  const hx = logoDataUrl ? M + 22 : M;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...NAVY);
  doc.text(s.practice.practice_name, hx, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...GREY);
  const head = [s.practice.practice_no ? `Practice no. ${s.practice.practice_no}` : null, s.practice.phone, s.practice.email].filter(Boolean).join('  ·  ');
  doc.text(head, hx, y + 5);
  if (s.practice.address) doc.text(doc.splitTextToSize(s.practice.address.replace(/\n/g, ', '), W - (hx - M)) as string[], hx, y + 9.5);
  y = 34;
  doc.setDrawColor(...BLUE);
  doc.setLineWidth(0.6);
  doc.line(M, y, PAGE_W - M, y);

  // Date and addressee
  y += 9;
  doc.setFontSize(10.5);
  doc.setTextColor(...INK);
  doc.text(formatDate(letterDate), PAGE_W - M, y, { align: 'right' });
  if (s.referrer) {
    const to = [s.referrer.name, [s.referrer.profession, s.referrer.practice].filter(Boolean).join(', '), s.referrer.address?.replace(/\n/g, ', '), s.referrer.email]
      .filter((x): x is string => !!x && x.trim() !== '');
    doc.setFont('helvetica', 'bold');
    doc.text(to[0]!, M, y);
    doc.setFont('helvetica', 'normal');
    to.slice(1).forEach((line, i) => doc.text(doc.splitTextToSize(line, 110) as string[], M, y + LH * (i + 1)));
    y += LH * to.length + 4;
  } else {
    y += 4;
  }

  // Re: line
  y += 3;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...NAVY);
  doc.text(`${LETTER_KIND_LABELS[kind]}: ${patientName}`, M, y);
  y += LH + 0.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...GREY);
  const ids = [s.patient.date_of_birth ? `Born ${formatDate(s.patient.date_of_birth)}` : null, s.patient.id_number ? `ID ${s.patient.id_number}` : null, s.patient.file_no ? `File ${s.patient.file_no}` : null].filter(Boolean).join('  ·  ');
  if (ids) { doc.text(ids, M, y); y += LH; }
  y += 4;

  const ensure = (h: number) => {
    if (y + h > BOTTOM) { doc.addPage(); y = 22; }
  };
  const para = (text: string, opts: { bold?: boolean; color?: RGB } = {}) => {
    doc.setFont('helvetica', opts.bold ? 'bold' : 'normal');
    doc.setFontSize(10.5);
    doc.setTextColor(...(opts.color ?? INK));
    for (const block of text.split(/\n/)) {
      const lines = doc.splitTextToSize(block || ' ', W) as string[];
      for (const line of lines) { ensure(LH); doc.text(line, M, y); y += LH; }
    }
  };
  const section = (title: string, body: string | null | undefined) => {
    if (!body || !body.trim()) return;
    ensure(LH * 3);
    y += 2;
    para(title, { bold: true, color: NAVY });
    para(body.trim());
    y += 1.5;
  };

  para(salutation(s.referrer?.name));
  y += 2;
  const thanks = s.referrer ? `Thank you for referring ${s.patient.first_name}. ` : '';
  para(kind === 'discharge'
    ? `${thanks}${s.patient.first_name} has now been discharged from ${serviceName(s.plan?.discipline)}. A summary of the treatment and outcome follows.`
    : `${thanks}Please find below a progress report on ${s.patient.first_name}'s ${serviceName(s.plan?.discipline) === 'our care' ? 'care' : serviceName(s.plan?.discipline)}.`);
  y += 1;

  if (s.plan) {
    section('Condition', `${s.plan.condition}${s.plan.icd10_codes.length ? ` (ICD-10 ${s.plan.icd10_codes.join(', ')})` : ''}`);
    if (s.plan.sessions_done > 0) section('Sessions', sessionsLine(s.plan));
  }
  section('Assessment findings', s.text.findings);
  if (s.plan && kind === 'progress') section('Goals', s.plan.goals);
  section('Treatment provided', s.text.treatment);

  if (s.scores.length) {
    ensure(LH * 4);
    y += 2;
    para('Outcome measures', { bold: true, color: NAVY });
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M, bottom: PAGE_H - BOTTOM },
      head: [['Measure', 'First', 'Latest', 'Change']],
      body: s.scores.map(scoreRow),
      theme: 'plain',
      styles: { font: 'helvetica', fontSize: 9.5, textColor: INK, cellPadding: { top: 1.8, bottom: 1.8, left: 2, right: 2 }, lineColor: LINE, lineWidth: { bottom: 0.2 } },
      headStyles: { fontStyle: 'bold', textColor: GREY, fillColor: [239, 246, 255] },
      columnStyles: { 0: { cellWidth: 46 }, 3: { cellWidth: 38 } },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
  }

  section('Progress', s.text.progress);
  if (s.plan && kind === 'discharge') section('Outcome', s.plan.outcome_summary);
  section('Recommendations', s.text.recommendations);

  // Sign-off
  ensure(LH * 6);
  y += 4;
  para('Kind regards,');
  y += 8;
  para(s.author?.name ?? s.practice.practice_name, { bold: true });
  para(signatureTitle(s.author?.job_title, s.author?.discipline));
  const reg = [s.author?.hpcsa_no ? `HPCSA ${s.author.hpcsa_no}` : null, s.practice.practice_no ? `Pr. no. ${s.practice.practice_no}` : null].filter(Boolean).join('  ·  ');
  if (reg) para(reg, { color: GREY });

  // Footer on every page
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.3);
    doc.line(M, PAGE_H - 16, PAGE_W - M, PAGE_H - 16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...GREY);
    doc.text('Confidential: contains health information about the patient named above.', M, PAGE_H - 11);
    doc.text(`Page ${p} of ${pages}`, PAGE_W - M, PAGE_H - 11, { align: 'right' });
  }
  return doc;
}

export function letterPdfFile(input: LetterPdfInput, fileName: string): File {
  return new File([buildLetterPdf(input).output('blob')], fileName, { type: 'application/pdf' });
}
