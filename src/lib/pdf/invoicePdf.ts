// Builds the invoice PDF on the device. Everything printed comes from the invoice's snapshots,
// so an old invoice always looks exactly as it did when it was issued.
// "TAX INVOICE" and VAT appear only when the practice was VAT-registered when the invoice was issued.

import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import type { InvoiceWithDetails, Membership, Patient, PracticeSettings } from '../types';
import { formatZAR, plainSpaces } from '../money';
import { formatDate } from '../dates';
import { formatQuantity, formatRate, sumCents } from '../invoiceMath';

export interface InvoicePdfInput {
  invoice: InvoiceWithDetails;
  /** PNG data URL of the logo. Optional so the PDF can be built in tests. */
  logoDataUrl?: string;
  /** Compress the PDF streams (default true). Tests turn it off to read the text. */
  compress?: boolean;
  /** Leave out the ICD-10 column: the accountant's copy in the tax-year pack carries no diagnoses (POPIA). */
  hideDiagnoses?: boolean;
}

type RGB = [number, number, number];
const INK: RGB = [26, 34, 56];
const NAVY: RGB = [15, 122, 173];  // Omnacare blue
const GOLD: RGB = [91, 63, 138];   // Omnacare purple accent
const GREY: RGB = [95, 101, 119];
const GREEN: RGB = [47, 122, 58];
const RED: RGB = [197, 48, 48];
const LINE: RGB = [226, 222, 210];

const PAGE_W = 210;
const PAGE_H = 297;
const M = 15;

const money = (cents: number) => plainSpaces(formatZAR(cents));

function splitAddress(address: string | null | undefined): string[] {
  // Keep the address as typed (lines only); long lines wrap to the column width
  return (address ?? '').split(/\n/).map((p) => p.trim()).filter(Boolean);
}

export function isTaxInvoice(invoice: Pick<InvoiceWithDetails, 'seller_snapshot'>): boolean {
  return !!invoice.seller_snapshot?.vat_registered;
}

/** Lines for the "From" block. */
export function practiceLines(s: PracticeSettings): string[] {
  const out = [s.practice_name];
  if (s.legal_name && s.legal_name !== s.practice_name) out.push(s.legal_name);
  if (s.practice_no) out.push(`Practice no. ${s.practice_no}`);
  if (s.registration_no) out.push(`Reg. no. ${s.registration_no}`);
  if (s.vat_registered && s.vat_no) out.push(`VAT no. ${s.vat_no}`);
  out.push(...splitAddress(s.address));
  out.push([s.phone, s.alt_phone].filter(Boolean).join(' · '));
  if (s.email) out.push(s.email);
  return out;
}

/** Lines for the "Patient" block. */
export function patientLines(p: Patient): string[] {
  const out = [`${p.first_name} ${p.last_name}`];
  if (p.file_no) out.push(`File no. ${p.file_no}`);
  if (p.id_number) out.push(`ID ${p.id_number}`);
  else if (p.date_of_birth) out.push(`Born ${formatDate(p.date_of_birth)}`);
  out.push(...splitAddress(p.address));
  if (p.phone) out.push(p.phone);
  if (p.email) out.push(p.email);
  return out;
}

/** Lines for the "Medical aid" block. */
export function membershipLines(m: Membership & { scheme_name: string }, patient: Patient): string[] {
  const out = [m.scheme_name];
  if (m.plan) out.push(`Plan: ${m.plan}`);
  out.push(`Member no. ${m.member_no}`);
  if (m.dependant_code) out.push(`Dependant code ${m.dependant_code}`);
  out.push(`Main member: ${m.is_main_member ? `${patient.first_name} ${patient.last_name}` : (m.main_member_name ?? '')}`);
  if (!m.is_main_member && m.main_member_id_number) out.push(`Main member ID ${m.main_member_id_number}`);
  return out;
}

export function bankLines(s: PracticeSettings): [string, string][] {
  const rows: [string, string | null][] = [
    ['Bank', s.bank_name], ['Account name', s.account_name], ['Account number', s.account_no], ['Branch code', s.branch_code], ['Account type', s.account_type],
  ];
  return rows.filter((r): r is [string, string] => !!r[1] && r[1].trim() !== '');
}

export function invoiceTotals(invoice: InvoiceWithDetails) {
  const paidCents = sumCents(invoice.payments.map((p) => Number(p.amount_cents)));
  const totalCents = Number(invoice.total_cents);
  const balanceCents = totalCents - paidCents;
  const fullyPaid = invoice.status === 'issued' && invoice.payments.length > 0 && balanceCents <= 0;
  const last = [...invoice.payments].sort((a, b) => a.paid_on.localeCompare(b.paid_on)).at(-1);
  return { subtotalCents: Number(invoice.subtotal_cents), vatCents: Number(invoice.vat_cents), totalCents, paidCents, balanceCents, paidOn: fullyPaid && last ? last.paid_on : null };
}

export function buildInvoicePdf({ invoice, logoDataUrl, compress = true, hideDiagnoses = false }: InvoicePdfInput): jsPDF {
  if (invoice.status === 'draft' || !invoice.number || !invoice.issue_date) throw new Error('Only issued or void invoices have a PDF');
  const seller = invoice.seller_snapshot;
  const patient = invoice.patient_snapshot;
  if (!seller || !patient) throw new Error('This invoice is missing its issued details');
  const tax = isTaxInvoice(invoice);
  const title = tax ? 'TAX INVOICE' : 'INVOICE';

  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress });
  doc.setProperties({ title: `${tax ? 'Tax invoice' : 'Invoice'} ${invoice.number}`, author: seller.practice_name, creator: 'Omnacare Administrative' });
  const totals = invoiceTotals(invoice);

  // ---------- Header ----------
  let y = M;
  if (logoDataUrl) doc.addImage(logoDataUrl, 'PNG', M, y - 2, 22, 22);
  const textX = logoDataUrl ? M + 26 : M;
  doc.setFont('helvetica', 'bold').setFontSize(18).setTextColor(...NAVY).text(plainSpaces(seller.practice_name), textX, y + 8);
  if (seller.practice_no) doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...GOLD).text(`PRACTICE NO. ${seller.practice_no}`, textX, y + 14, { charSpace: 0.3 });

  doc.setFont('helvetica', 'bold').setFontSize(tax ? 22 : 26).setTextColor(...NAVY).text(title, PAGE_W - M, y + 9, { align: 'right' });
  doc.setFont('helvetica', 'normal').setFontSize(10);
  const meta: [string, string][] = [['Invoice no.', invoice.number], ['Date', formatDate(invoice.issue_date)]];
  if (invoice.due_date) meta.push(['Due', formatDate(invoice.due_date)]);
  meta.forEach(([label, value], i) => {
    const ly = y + 16 + i * 5;
    doc.setTextColor(...GREY).text(label, PAGE_W - M - 32, ly, { align: 'right' });
    doc.setTextColor(...INK).setFont('helvetica', 'bold').text(value, PAGE_W - M, ly, { align: 'right' });
    doc.setFont('helvetica', 'normal');
  });
  y = M + 16 + meta.length * 5 + 3;
  doc.setDrawColor(...GOLD).setLineWidth(0.8).line(M, y, PAGE_W - M, y);
  y += 8;

  // ---------- From / Patient / Medical aid ----------
  const membership = invoice.bill_to === 'medical_aid' ? invoice.membership_snapshot : null;
  const blocks: [string, string[]][] = [['From', practiceLines(seller)], ['Patient', patientLines(patient)]];
  if (membership) blocks.push(['Medical aid', membershipLines(membership, patient)]);
  const gap = 8;
  const colW = (PAGE_W - 2 * M - gap * (blocks.length - 1)) / blocks.length;
  let blockEnd = y;
  blocks.forEach(([heading, lines], bi) => {
    const x = M + bi * (colW + gap);
    doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(...GREY).text(heading.toUpperCase(), x, y, { charSpace: 0.3 });
    let by = y + 5;
    lines.forEach((line, i) => {
      doc.setFont('helvetica', i === 0 ? 'bold' : 'normal').setFontSize(i === 0 ? 10.5 : 9).setTextColor(...INK);
      const wrapped = doc.splitTextToSize(plainSpaces(line), colW) as string[];
      doc.text(wrapped, x, by);
      by += wrapped.length * (i === 0 ? 5 : 4.3);
    });
    blockEnd = Math.max(blockEnd, by);
  });
  y = blockEnd + 4;

  // ---------- Lines ----------
  const lines = [...invoice.invoice_lines].sort((a, b) => a.position - b.position);
  const cols: { head: string; cell: (l: (typeof lines)[number]) => string; style: Record<string, unknown> }[] = [
    { head: 'Date', cell: (l) => (l.service_date ? formatDate(l.service_date) : ''), style: { cellWidth: 21 } },
    { head: 'Code', cell: (l) => [l.tariff_code, l.nappi_code ? `NAPPI ${l.nappi_code}` : null].filter(Boolean).join('\n'), style: { cellWidth: 18 } },
    { head: 'Description', cell: (l) => plainSpaces(l.description), style: { cellWidth: 'auto' } },
    ...(hideDiagnoses ? [] : [{ head: 'ICD-10', cell: (l: (typeof lines)[number]) => l.icd10_codes.join(', '), style: { cellWidth: 22 } }]),
    { head: 'Qty', cell: (l) => formatQuantity(Number(l.quantity)), style: { cellWidth: 10, halign: 'right' } },
    { head: tax ? 'Unit (excl.)' : 'Unit price', cell: (l) => money(Number(l.unit_price_cents)), style: { cellWidth: 23, halign: 'right' } },
    { head: 'Amount', cell: (l) => money(Number(l.amount_cents)), style: { cellWidth: 24, halign: 'right' } },
  ];
  const firstNumeric = cols.findIndex((c) => c.head === 'Qty');
  autoTable(doc, {
    startY: y,
    margin: { left: M, right: M },
    head: [cols.map((c) => c.head)],
    body: lines.map((l) => cols.map((c) => c.cell(l))),
    theme: 'plain',
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: { top: 2.2, bottom: 2.2, left: 1.8, right: 1.8 }, textColor: INK, valign: 'top' },
    headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontStyle: 'bold' },
    bodyStyles: { lineColor: LINE, lineWidth: { bottom: 0.2 } },
    columnStyles: Object.fromEntries(cols.map((c, i) => [i, c.style])),
    didParseCell: (data) => {
      if (data.section === 'head' && data.column.index >= firstNumeric) data.cell.styles.halign = 'right';
    },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;

  const ensureSpace = (needed: number) => {
    if (y + needed > PAGE_H - 25) {
      doc.addPage();
      y = M;
    }
  };

  // ---------- Totals ----------
  ensureSpace(36);
  const labelX = PAGE_W - M - 40;
  const rows: [string, string, boolean][] = [];
  if (tax || totals.vatCents > 0) {
    rows.push(['Subtotal (excl. VAT)', money(totals.subtotalCents), false]);
    rows.push([`VAT (${formatRate(invoice.vat_rate_bp)})`, money(totals.vatCents), false]);
  }
  rows.push([tax ? 'Total (incl. VAT)' : 'Total', money(totals.totalCents), false]);
  rows.push(['Paid', money(totals.paidCents), false]);
  rows.push(['Balance due', money(invoice.status === 'void' ? 0 : Math.max(totals.balanceCents, 0)), true]);
  const totalsTop = y;
  rows.forEach(([label, value, bold]) => {
    if (bold) doc.setDrawColor(...INK).setLineWidth(0.3).line(labelX - 30, y - 4, PAGE_W - M, y - 4);
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(bold ? 12 : 10).setTextColor(...(bold ? INK : GREY));
    doc.text(label, labelX, y, { align: 'right' });
    doc.setTextColor(...INK).text(value, PAGE_W - M, y, { align: 'right' });
    y += bold ? 8 : 6;
  });

  // ---------- Paid stamp ----------
  if (totals.paidOn) {
    const angle = 8;
    const rad = (angle * Math.PI) / 180;
    const sx = M + 8;
    const sy = totalsTop + 15;
    const rotate = ([bx, by]: [number, number]): [number, number] => [sx + bx * Math.cos(rad) + by * Math.sin(rad), sy - bx * Math.sin(rad) + by * Math.cos(rad)];
    doc.setTextColor(...GREEN).setFont('helvetica', 'bold').setFontSize(30).text('PAID', sx, sy, { angle });
    doc.setFontSize(10).text(formatDate(totals.paidOn), ...rotate([1, 7]), { angle });
    doc.setDrawColor(...GREEN).setLineWidth(1.1);
    const box = ([[-4, -13], [40, -13], [40, 10], [-4, 10]] as [number, number][]).map(rotate);
    for (let i = 0; i < 4; i++) {
      const a = box[i]!;
      const b = box[(i + 1) % 4]!;
      doc.line(a[0], a[1], b[0], b[1]);
    }
    y = Math.max(y, totalsTop + 28);
  }

  // ---------- Void notice ----------
  if (invoice.status === 'void') {
    const reason = doc.splitTextToSize(
      `VOID: ${plainSpaces(invoice.void_reason ?? '')}${invoice.voided_at ? ` (voided ${formatDate(invoice.voided_at.slice(0, 10))})` : ''}`,
      PAGE_W - 2 * M - 10,
    ) as string[];
    const boxH = 11 + reason.length * 5;
    y += 2;
    ensureSpace(boxH + 4);
    doc.setDrawColor(...RED).setLineWidth(0.6).roundedRect(M, y, PAGE_W - 2 * M, boxH, 2, 2, 'S');
    doc.setTextColor(...RED).setFont('helvetica', 'bold').setFontSize(10).text(reason, M + 5, y + 6);
    doc.setFont('helvetica', 'normal').setFontSize(8.5).text('This invoice was cancelled. Nothing is owed on it.', M + 5, y + 6 + reason.length * 5);
    y += boxH + 6;
  }

  // ---------- Payment box ----------
  y += 2;
  const bank = bankLines(seller);
  if (invoice.status !== 'void') {
    const boxH = 12 + Math.max(bank.length, 1) * 5 + 8;
    ensureSpace(boxH + 4);
    doc.setFillColor(250, 250, 247).setDrawColor(...LINE).setLineWidth(0.2).roundedRect(M, y, PAGE_W - 2 * M, boxH, 2, 2, 'FD');
    let py = y + 7;
    doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...INK).text('How to pay', M + 5, py);
    py += 6;
    doc.setFontSize(9.5);
    if (bank.length === 0) {
      doc.setFont('helvetica', 'normal').text(`Please pay at reception, or call ${seller.phone} for payment details.`, M + 5, py);
      py += 5;
    }
    bank.forEach(([label, value]) => {
      doc.setFont('helvetica', 'normal').setTextColor(...GREY).text(label, M + 5, py);
      doc.setTextColor(...INK).setFont('helvetica', 'bold').text(plainSpaces(value), M + 45, py);
      py += 5;
    });
    py += 1;
    doc.setFont('helvetica', 'normal').setTextColor(...INK).text('Please use ', M + 5, py);
    const w1 = doc.getTextWidth('Please use ');
    doc.setFont('helvetica', 'bold').text(invoice.number, M + 5 + w1, py);
    const w2 = doc.getTextWidth(invoice.number);
    doc.setFont('helvetica', 'normal').text(' as your payment reference.', M + 5 + w1 + w2, py);
    y += boxH + 6;
  }

  // ---------- Notes ----------
  if (invoice.notes && invoice.notes.trim()) {
    const wrapped = doc.splitTextToSize(plainSpaces(invoice.notes.trim()), PAGE_W - 2 * M) as string[];
    ensureSpace(8 + wrapped.length * 4.4);
    doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(...GREY).text('NOTES', M, y, { charSpace: 0.3 });
    doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...INK).text(wrapped, M, y + 5);
  }

  // ---------- Void watermark ----------
  if (invoice.status === 'void') {
    for (let p = 1; p <= doc.getNumberOfPages(); p++) {
      doc.setPage(p);
      doc.saveGraphicsState();
      doc.setGState(doc.GState({ opacity: 0.18 }));
      doc.setTextColor(...RED).setFont('helvetica', 'bold').setFontSize(120).text('VOID', 42, 215, { angle: 40 });
      doc.restoreGraphicsState();
    }
  }

  // ---------- Footer ----------
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...LINE).setLineWidth(0.2).line(M, PAGE_H - 20, PAGE_W - M, PAGE_H - 20);
    doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...NAVY);
    if (seller.invoice_footer) doc.text(plainSpaces(seller.invoice_footer), PAGE_W / 2, PAGE_H - 14, { align: 'center' });
    doc.setFont('helvetica', 'normal').setTextColor(...GREY).text(`${plainSpaces(seller.practice_name)} · ${seller.phone} · ${seller.email}`, PAGE_W / 2, PAGE_H - 9, { align: 'center' });
    if (pages > 1) doc.setFontSize(8).text(`Page ${p} of ${pages}`, PAGE_W - M, PAGE_H - 9, { align: 'right' });
  }
  return doc;
}

export function invoicePdfFile(input: InvoicePdfInput, fileName: string): File {
  const blob = buildInvoicePdf(input).output('blob');
  return new File([blob], fileName, { type: 'application/pdf' });
}
