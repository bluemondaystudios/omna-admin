// Tax-year figures. Income is counted when it's received (payments from patients and medical aids);
// invoiced totals and the balance outstanding at year end are shown alongside; the accountant decides the basis.

import type { FinancialYear } from '../dates';
import type { InvoiceWithDetails } from '../types';
import { EXPENSE_CATEGORIES, type ExpenseCategory } from '../expenseCategories';

export interface ReportExpense {
  spent_on: string;
  amount_cents: number;
  vat_cents: number;
  category: ExpenseCategory;
}

export interface YearReport {
  receivedCents: number;
  fromPatientsCents: number;
  fromSchemesCents: number;
  paymentCount: number;
  invoicedCents: number;
  invoiceCount: number;
  voidCount: number;
  /** VAT charged on invoices issued in the year (0 unless the practice was VAT-registered). */
  outputVatCents: number;
  outstandingAtYearEndCents: number;
  expensesCents: number;
  /** VAT shown on suppliers' slips, as recorded with each expense. */
  inputVatCents: number;
  expenseCount: number;
  byCategory: { category: ExpenseCategory; cents: number; count: number }[];
  netCents: number;
}

const inYear = (d: string | null, fy: FinancialYear) => !!d && d >= fy.start && d <= fy.end;

export function computeYearReport(fy: FinancialYear, invoices: InvoiceWithDetails[], expenses: ReportExpense[]): YearReport {
  const r = { receivedCents: 0, fromPatientsCents: 0, fromSchemesCents: 0, paymentCount: 0, invoicedCents: 0, invoiceCount: 0, voidCount: 0, outputVatCents: 0, outstanding: 0 };
  for (const inv of invoices) {
    if (inv.status === 'draft' || !inv.issue_date || inv.issue_date > fy.end) continue;
    for (const p of inv.payments) {
      if (!inYear(p.paid_on, fy)) continue;
      const c = Number(p.amount_cents);
      r.receivedCents += c;
      if (p.payer === 'medical_aid') r.fromSchemesCents += c;
      else r.fromPatientsCents += c;
      r.paymentCount++;
    }
    if (inv.status === 'void') {
      if (inYear(inv.issue_date, fy)) r.voidCount++;
      continue;
    }
    if (inYear(inv.issue_date, fy)) {
      r.invoicedCents += Number(inv.total_cents);
      r.outputVatCents += Number(inv.vat_cents);
      r.invoiceCount++;
    }
    const paidByYearEnd = inv.payments.filter((p) => p.paid_on <= fy.end).reduce((s, p) => s + Number(p.amount_cents), 0);
    r.outstanding += Math.max(Number(inv.total_cents) - paidByYearEnd, 0);
  }

  const cat = new Map<ExpenseCategory, { cents: number; count: number }>();
  let expensesCents = 0;
  let inputVatCents = 0;
  let expenseCount = 0;
  for (const e of expenses) {
    if (!inYear(e.spent_on, fy)) continue;
    const c = Number(e.amount_cents);
    expensesCents += c;
    inputVatCents += Number(e.vat_cents ?? 0);
    expenseCount++;
    const a = cat.get(e.category) ?? { cents: 0, count: 0 };
    cat.set(e.category, { cents: a.cents + c, count: a.count + 1 });
  }
  const order = new Map(EXPENSE_CATEGORIES.map((c, i) => [c.value, i]));
  return {
    receivedCents: r.receivedCents, fromPatientsCents: r.fromPatientsCents, fromSchemesCents: r.fromSchemesCents, paymentCount: r.paymentCount,
    invoicedCents: r.invoicedCents, invoiceCount: r.invoiceCount, voidCount: r.voidCount, outputVatCents: r.outputVatCents,
    outstandingAtYearEndCents: r.outstanding, expensesCents, inputVatCents, expenseCount,
    byCategory: [...cat.entries()].map(([category, v]) => ({ category, ...v }))
      .sort((x, y) => y.cents - x.cents || (order.get(x.category) ?? 0) - (order.get(y.category) ?? 0)),
    netCents: r.receivedCents - expensesCents,
  };
}
