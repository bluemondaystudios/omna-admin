// A progress report for a funder or case manager, across every discipline treating the patient.
// Printed only from the report's frozen snapshot.
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { formatDate } from '../dates';
import { disciplineLabel, signatureTitle } from '../disciplines';
import { requestSummary } from '../funding';
import { scoreRow } from '../letters';
import type { FunderReportSnapshot } from '../types';

export interface FunderReportPdfInput {
  periodFrom: string;
  periodTo: string;
  createdOn: string;
  snapshot: FunderReportSnapshot;
  logoDataUrl?: string;
  compress?: boolean;
}

type RGB = [number, number, number];
const INK: RGB = [31, 41, 55];
const BLUE: RGB = [15, 122, 173];
const NAVY: RGB = [28, 43, 58];
const PURPLE: RGB = [91, 63, 138];
const GREY: RGB = [91, 100, 114];
const LINE: RGB = [226, 232, 239];
const TINT: RGB = [231, 244, 251];

const PAGE_W = 210;
const PAGE_H = 297;
const M = 18;
const W = PAGE_W - 2 * M;
const BOTTOM = PAGE_H - 24;
const LH = 5;

export function buildFunderReportPdf({ periodFrom, periodTo, createdOn, snapshot: s, logoDataUrl, compress = true }: FunderReportPdfInput): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress });
  const name = `${s.patient.first_name} ${s.patient.last_name}`;
  doc.setProperties({ title: `Progress report for ${s.funder.name}: ${name}`, creator: s.practice.practice_name });
  let y = 18;

  // Letterhead
  if (logoDataUrl) doc.addImage(logoDataUrl, 'PNG', M, 9, 20, 20);
  const hx = logoDataUrl ? M + 24 : M;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(...NAVY);
  doc.text(s.practice.practice_name, hx, y);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...GREY);
  doc.text([s.practice.practice_no ? `Practice no. ${s.practice.practice_no}` : null, s.practice.phone, s.practice.email].filter(Boolean).join('  ·  '), hx, y + 5);
  if (s.practice.address) doc.text(doc.splitTextToSize(s.practice.address.replace(/\n/g, ', '), W - (hx - M)) as string[], hx, y + 9.5);
  y = 34;
  doc.setDrawColor(...BLUE); doc.setLineWidth(0.6); doc.line(M, y, PAGE_W - M, y);

  const ensure = (h: number) => { if (y + h > BOTTOM) { doc.addPage(); y = 22; } };
  const para = (text: string, o: { bold?: boolean; color?: RGB; size?: number; x?: number; w?: number } = {}) => {
    doc.setFont('helvetica', o.bold ? 'bold' : 'normal'); doc.setFontSize(o.size ?? 10.5); doc.setTextColor(...(o.color ?? INK));
    for (const block of text.split('\n')) {
      for (const line of doc.splitTextToSize(block || ' ', o.w ?? W) as string[]) { ensure(LH); doc.text(line, o.x ?? M, y); y += LH; }
    }
  };
  const heading = (t: string, color: RGB = NAVY) => { ensure(LH * 3); y += 3; para(t, { bold: true, color, size: 11.5 }); y += 0.5; };

  // Title and who it's for
  y += 9;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(...NAVY);
  doc.text('Rehabilitation progress report', M, y);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(...INK);
  doc.text(formatDate(createdOn), PAGE_W - M, y, { align: 'right' });
  y += 8;

  const box = [
    ['For', [s.funder.name, s.funder.contact_person ? `Attention: ${s.funder.contact_person}` : null, s.funder.email].filter(Boolean).join('\n')],
    ['Patient', [name, s.patient.date_of_birth ? `Born ${formatDate(s.patient.date_of_birth)}` : null, s.patient.id_number ? `ID ${s.patient.id_number}` : null, s.patient.file_no ? `File ${s.patient.file_no}` : null].filter(Boolean).join(' · ')],
    ...(s.membership ? [['Medical aid', [s.membership.scheme, s.membership.plan, `Member no. ${s.membership.member_no}`, s.membership.dependant_code ? `Dep. ${s.membership.dependant_code}` : null].filter(Boolean).join(' · ')]] : []),
    ['Period', `${formatDate(periodFrom)} to ${formatDate(periodTo)}`],
  ] as [string, string][];
  autoTable(doc, {
    startY: y, margin: { left: M, right: M }, body: box, theme: 'plain',
    styles: { font: 'helvetica', fontSize: 10, textColor: INK, cellPadding: { top: 1.6, bottom: 1.6, left: 3, right: 3 } },
    columnStyles: { 0: { cellWidth: 30, fontStyle: 'bold', textColor: GREY } },
    bodyStyles: { fillColor: TINT },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;

  if (s.text.summary) { heading('Summary'); para(s.text.summary); }

  // Authorisations and use
  if (s.authorisations.length) {
    heading('Authorised sessions');
    autoTable(doc, {
      startY: y, margin: { left: M, right: M, bottom: PAGE_H - BOTTOM },
      head: [['Discipline', 'Reference', 'Valid', 'Used / authorised']],
      body: s.authorisations.map((a) => [disciplineLabel(a.discipline) ?? a.discipline, a.reference ?? '–', `${formatDate(a.valid_from)} – ${formatDate(a.valid_to)}`, `${a.sessions_used} / ${a.sessions_authorised}`]),
      theme: 'plain',
      styles: { font: 'helvetica', fontSize: 9.5, textColor: INK, cellPadding: { top: 1.8, bottom: 1.8, left: 2, right: 2 }, lineColor: LINE, lineWidth: { bottom: 0.2 } },
      headStyles: { fontStyle: 'bold', textColor: GREY, fillColor: TINT },
      columnStyles: { 3: { halign: 'right', cellWidth: 32 } },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 3;
  }

  // Each discipline
  const disciplines = [...new Set(s.plans.map((p) => p.discipline ?? 'other'))];
  for (const d of disciplines) {
    const plans = s.plans.filter((p) => (p.discipline ?? 'other') === d);
    const words = s.text.disciplines[d];
    heading(disciplineLabel(d) ?? 'Other', PURPLE);
    for (const p of plans) {
      para(`${p.condition}${p.icd10_codes.length ? ` (ICD-10 ${p.icd10_codes.join(', ')})` : ''}`, { bold: true });
      para([`${p.sessions_in_period} session${p.sessions_in_period === 1 ? '' : 's'} in this period`, p.author_name ? `led by ${p.author_name}` : null,
        p.status !== 'active' ? `${p.status} ${p.ended_on ? formatDate(p.ended_on) : ''}`.trim() : null].filter(Boolean).join(' · '), { color: GREY, size: 9.5 });
      if (p.goals) { para('Goals', { bold: true, size: 9.5, color: GREY }); para(p.goals.split('\n').filter((g) => g.trim()).map((g) => `•  ${g.trim()}`).join('\n')); }
      if (p.scores.length) {
        autoTable(doc, {
          startY: y + 1, margin: { left: M, right: M, bottom: PAGE_H - BOTTOM },
          head: [['Measure', 'First', 'Latest', 'Change']], body: p.scores.map(scoreRow), theme: 'plain',
          styles: { font: 'helvetica', fontSize: 9, textColor: INK, cellPadding: { top: 1.5, bottom: 1.5, left: 2, right: 2 }, lineColor: LINE, lineWidth: { bottom: 0.2 } },
          headStyles: { fontStyle: 'bold', textColor: GREY }, columnStyles: { 0: { cellWidth: 42 }, 3: { cellWidth: 36 } },
        });
        y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 2;
      }
      if (p.outcome_summary && p.status !== 'active') { para('Outcome', { bold: true, size: 9.5, color: GREY }); para(p.outcome_summary); }
      y += 1.5;
    }
    if (words?.progress) { para('Progress', { bold: true, size: 9.5, color: GREY }); para(words.progress); }
    if (words?.request_sessions) { y += 1; para(`Requested: ${words.request_sessions} further session${words.request_sessions === 1 ? '' : 's'}`, { bold: true, color: BLUE }); }
  }

  if (s.text.recommendations) { heading('Recommendations'); para(s.text.recommendations); }
  const asked = requestSummary(s.text.disciplines);
  if (asked) { y += 2; para(`We kindly request authorisation for ${asked}.`, { bold: true }); }

  // Sign-off
  ensure(LH * 6); y += 6;
  para('Kind regards,'); y += 7;
  para(s.author?.name ?? s.practice.practice_name, { bold: true });
  para(`${signatureTitle(s.author?.job_title, s.author?.discipline)} · on behalf of the ${s.practice.practice_name} team`);
  if (s.author?.hpcsa_no) para(`HPCSA ${s.author.hpcsa_no}`, { color: GREY });

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(M, PAGE_H - 16, PAGE_W - M, PAGE_H - 16);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...GREY);
    doc.text('Confidential: contains health information about the patient named above.', M, PAGE_H - 11);
    doc.text(`Page ${p} of ${pages}`, PAGE_W - M, PAGE_H - 11, { align: 'right' });
  }
  return doc;
}

export function funderReportPdfFile(input: FunderReportPdfInput, fileName: string): File {
  return new File([buildFunderReportPdf(input).output('blob')], fileName, { type: 'application/pdf' });
}
