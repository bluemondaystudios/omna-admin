// The tax-year export pack for SARS or an accountant. Contents are built by pure functions (tested);
// fetching and zipping are injected. Invoice PDFs in the pack leave out ICD-10 codes: an accountant
// needs the income records, not patients' diagnoses (POPIA: share only what's needed).

import type { FinancialYear } from '../dates';
import { formatDate } from '../dates';
import { centsToDecimal } from '../money';
import { categoryLabel, type ExpenseCategory } from '../expenseCategories';
import { CLAIM_STATUS_LABEL, METHOD_LABEL, claimPaidCents, invoiceFileName } from '../billing';
import type { InvoiceWithDetails, PaymentMethod, PracticeSettings } from '../types';
import { toCsv } from './csv';
import { packName, receiptFileName } from './names';
import { computeYearReport, type YearReport } from './yearReport';
import type { ZipEntry } from './zip';

export interface PackExpense {
  id: string;
  spent_on: string;
  amount_cents: number;
  vat_cents: number;
  category: ExpenseCategory;
  supplier: string | null;
  description: string | null;
  payment_method: PaymentMethod;
  receipt_path: string | null;
}

export interface YearData {
  fy: FinancialYear;
  settings: PracticeSettings;
  /** Issued and void invoices issued on or before the year end, with lines, payments and claims. */
  invoices: InvoiceWithDetails[];
  /** Expenses dated in the year, not deleted. */
  expenses: PackExpense[];
}

const amount = (cents: number) => centsToDecimal(Number(cents));
const inYear = (d: string | null | undefined, fy: FinancialYear) => !!d && d >= fy.start && d <= fy.end;
const patientOf = (i: InvoiceWithDetails) => (i.patient_snapshot ? `${i.patient_snapshot.first_name} ${i.patient_snapshot.last_name}` : '');
const schemeOf = (i: InvoiceWithDetails) => i.membership_snapshot?.scheme_name ?? 'Medical aid';

export function yearReportOf(data: YearData): YearReport {
  return computeYearReport(data.fy, data.invoices, data.expenses);
}

export function summaryCsv(data: YearData, r = yearReportOf(data)): string {
  const rows: (string | number)[][] = [
    ['Money received (payments dated in the year)', amount(r.receivedCents), r.paymentCount],
    ['Received from patients', amount(r.fromPatientsCents), ''],
    ['Received from medical aids', amount(r.fromSchemesCents), ''],
    ['Invoiced (invoices issued in the year, excluding void)', amount(r.invoicedCents), r.invoiceCount],
    ['Void invoices issued in the year', amount(0), r.voidCount],
    [`Outstanding at year end (${data.fy.end})`, amount(r.outstandingAtYearEndCents), ''],
    ['VAT charged on invoices issued in the year', amount(r.outputVatCents), ''],
    ['Expenses total', amount(r.expensesCents), r.expenseCount],
    ['VAT shown on expense slips', amount(r.inputVatCents), ''],
    ...r.byCategory.map((c) => [`Expenses: ${categoryLabel(c.category)}`, amount(c.cents), c.count]),
    ['Received minus expenses', amount(r.netCents), ''],
  ];
  return toCsv(['item', 'amount', 'count'], rows);
}

export function invoicesCsv(data: YearData): string {
  const rows = data.invoices
    .filter((i) => inYear(i.issue_date, data.fy))
    .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))
    .map((i) => {
      const paid = i.payments.reduce((s, p) => s + Number(p.amount_cents), 0);
      const balance = i.status === 'void' ? 0 : Number(i.total_cents) - paid;
      return [i.number, i.status, i.issue_date, i.due_date, patientOf(i), i.patient_snapshot?.file_no ?? '', i.bill_to === 'medical_aid' ? schemeOf(i) : 'Cash',
        amount(i.subtotal_cents), amount(i.vat_cents), amount(i.total_cents), amount(paid), amount(balance), i.void_reason ?? '', invoiceFileName(i.number!)];
    });
  return toCsv(['number', 'status', 'issue_date', 'due_date', 'patient', 'file_no', 'billed_to', 'subtotal', 'vat', 'total', 'paid', 'balance', 'void_reason', 'pdf_file'], rows);
}

export function paymentsCsv(data: YearData): string {
  const rows = data.invoices
    .flatMap((i) => i.payments.filter((p) => inYear(p.paid_on, data.fy)).map((p) => ({ i, p })))
    .sort((a, b) => a.p.paid_on.localeCompare(b.p.paid_on) || (a.i.seq ?? 0) - (b.i.seq ?? 0))
    .map(({ i, p }) => [p.paid_on, i.number, patientOf(i), p.payer === 'medical_aid' ? schemeOf(i) : 'Patient', amount(p.amount_cents), METHOD_LABEL[p.method], p.reference ?? '']);
  return toCsv(['paid_on', 'invoice_number', 'patient', 'paid_by', 'amount', 'method', 'reference'], rows);
}

export function claimsCsv(data: YearData): string {
  const rows = data.invoices
    .flatMap((i) => i.claims.filter((c) => inYear(c.submitted_on, data.fy)).map((c) => ({ i, c })))
    .sort((a, b) => a.c.submitted_on.localeCompare(b.c.submitted_on))
    .map(({ i, c }) => [c.submitted_on, i.number, patientOf(i), schemeOf(i), amount(c.claimed_cents), amount(claimPaidCents(c, i.payments)), CLAIM_STATUS_LABEL[c.status], c.scheme_reference ?? '', c.rejection_reason ?? '']);
  return toCsv(['submitted_on', 'invoice_number', 'patient', 'scheme', 'claimed', 'scheme_paid', 'status', 'scheme_reference', 'rejection_reason'], rows);
}

export function expensesCsv(data: YearData): string {
  const rows = [...data.expenses]
    .filter((e) => inYear(e.spent_on, data.fy))
    .sort((a, b) => a.spent_on.localeCompare(b.spent_on))
    .map((e) => [e.spent_on, categoryLabel(e.category), e.supplier ?? '', e.description ?? '', METHOD_LABEL[e.payment_method], amount(e.amount_cents), amount(e.vat_cents ?? 0), e.receipt_path ? receiptFileName(e) : '']);
  return toCsv(['date', 'category', 'supplier', 'note', 'method', 'amount', 'vat', 'receipt_file'], rows);
}

export function packReadme(data: YearData, generatedAt: Date, r = yearReportOf(data), skipped: string[] = []): string {
  const s = data.settings;
  const lines = [
    `${s.practice_name}: records for the ${data.fy.label} tax year`,
    `Period: ${formatDate(data.fy.start)} to ${formatDate(data.fy.end)} (${data.fy.start} to ${data.fy.end})`,
    `Generated: ${generatedAt.toLocaleString('en-ZA', { dateStyle: 'long', timeStyle: 'short' })} by Omnacare Administrative`,
    '',
    'WHAT IS IN THIS FOLDER',
    '  summary.csv    Totals for the year: money received (from patients and from medical aids),',
    '                 invoiced, outstanding at year end, VAT, expenses by category, received minus expenses.',
    '  invoices.csv   Every invoice issued in the year, void ones included, with what was paid.',
    '  payments.csv   Every payment received in the year, from patients and medical aids.',
    '  claims.csv     Medical aid claims submitted in the year, what each scheme paid, and rejections.',
    '  expenses.csv   Every expense dated in the year, with the file name of its receipt photo.',
    '  invoices/      A PDF of each invoice in invoices.csv, as issued, WITHOUT diagnosis (ICD-10) codes.',
    '  receipts/      A photo of each expense receipt, named date_category_amount_id.jpg.',
    '',
    'HOW THE FIGURES ARE WORKED OUT',
    '  - Amounts are in South African rand (ZAR), written as plain decimals (1200.50).',
    '    Dates are written as year-month-day (2026-11-26).',
    '  - Income is counted when it was received (payments.csv). Invoiced totals and the',
    '    balance outstanding at year end are given too; your accountant decides the basis.',
    s.vat_registered
      ? '  - The practice is VAT-registered: invoice totals include VAT, shown separately in invoices.csv.'
      : '  - The practice is not VAT-registered (as at this export): invoices carry no VAT unless shown in invoices.csv.',
    '  - Void invoices were cancelled. They keep their numbers so the sequence has no gaps,',
    '    and nothing is owed on them.',
    '  - Patients\' diagnosis codes are left out of this pack on purpose: they are health information',
    '    and aren\'t needed for tax. The practice keeps the full invoices.',
    '',
    `TOTALS  received ${centsToDecimal(r.receivedCents)}  ·  invoiced ${centsToDecimal(r.invoicedCents)}  ·  expenses ${centsToDecimal(r.expensesCents)}  ·  received minus expenses ${centsToDecimal(r.netCents)}`,
    `COUNTS  ${r.invoiceCount} invoices (+${r.voidCount} void)  ·  ${r.paymentCount} payments  ·  ${r.expenseCount} expenses`,
    '',
    'CONFIDENTIAL: this folder names patients. Keep it safe and share it only with your accountant or SARS.',
  ];
  if (skipped.length) lines.push('', 'MISSING FILES (could not be downloaded when this pack was made):', ...skipped.map((p) => `  ${p}`));
  lines.push('', `Contact: ${s.phone} · ${s.email}`);
  return lines.join('\r\n') + '\r\n';
}

export interface PackDeps {
  /** PDF bytes for an issued or void invoice (the accountant's copy, without diagnoses). */
  invoicePdf: (inv: InvoiceWithDetails) => Uint8Array;
  receipt: (path: string) => Promise<Uint8Array | null>;
}

/** Every file in the pack, in order. The README goes last so it can list anything missing. */
export function packEntries(data: YearData, deps: PackDeps): { root: string; entries: ZipEntry[] } {
  const root = packName(data.fy);
  const r = yearReportOf(data);
  const entries: ZipEntry[] = [
    { path: `${root}/summary.csv`, data: summaryCsv(data, r) },
    { path: `${root}/invoices.csv`, data: invoicesCsv(data) },
    { path: `${root}/payments.csv`, data: paymentsCsv(data) },
    { path: `${root}/claims.csv`, data: claimsCsv(data) },
    { path: `${root}/expenses.csv`, data: expensesCsv(data) },
  ];
  for (const inv of data.invoices.filter((i) => inYear(i.issue_date, data.fy)).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))) {
    entries.push({ path: `${root}/invoices/${invoiceFileName(inv.number!)}`, data: async () => deps.invoicePdf(inv) });
  }
  const missing: string[] = [];
  for (const e of data.expenses.filter((x) => x.receipt_path && inYear(x.spent_on, data.fy))) {
    const path = `${root}/receipts/${receiptFileName(e)}`;
    entries.push({
      path,
      data: async () => {
        const bytes = await deps.receipt(e.receipt_path!).catch(() => null);
        if (!bytes) missing.push(path.slice(root.length + 1));
        return bytes;
      },
    });
  }
  entries.push({ path: `${root}/README.txt`, data: async () => new TextEncoder().encode(packReadme(data, new Date(), r, missing)) });
  return { root, entries };
}
