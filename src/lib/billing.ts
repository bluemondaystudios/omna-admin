import { displayStatus } from './invoiceStatus';
import { formatZAR, plainSpaces } from './money';
import type { Claim, ClaimStatus, InvoiceBalance, Payment, PaymentMethod } from './types';

export const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'unpaid', label: 'Unpaid' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'paid', label: 'Paid' },
  { id: 'drafts', label: 'Drafts' },
  { id: 'void', label: 'Void' },
] as const;
export type FilterId = (typeof FILTERS)[number]['id'];

export function isFilterId(v: string | null): v is FilterId {
  return FILTERS.some((f) => f.id === v);
}

/** "Unpaid" means anything still owing, overdue included. */
export function matchesFilter(row: InvoiceBalance, filter: FilterId): boolean {
  const s = displayStatus(row);
  switch (filter) {
    case 'all': return true;
    case 'unpaid': return s === 'unpaid' || s === 'partly_paid' || s === 'overdue';
    case 'overdue': return s === 'overdue';
    case 'paid': return s === 'paid';
    case 'drafts': return s === 'draft';
    case 'void': return s === 'void';
  }
}

/** Search by invoice number (“inv3”, “3”, “INV-0003”), patient name or file number. */
export function matchesSearch(row: InvoiceBalance, term: string): boolean {
  const t = term.trim().toLowerCase();
  if (!t) return true;
  if (row.patient_name.toLowerCase().includes(t)) return true;
  if (row.file_no && row.file_no.toLowerCase().includes(t)) return true;
  if (!row.number) return 'draft'.includes(t);
  const num = row.number.toLowerCase();
  const digits = t.replace(/\D/g, '');
  if (digits === '') return num.includes(t);
  const letters = t.replace(/[^a-z]/g, '');
  return Number(num.replace(/\D/g, '')) === Number(digits) && num.replace(/[^a-z]/g, '').startsWith(letters);
}

export const METHOD_LABEL: Record<PaymentMethod, string> = { eft: 'EFT', cash: 'Cash', card: 'Card', other: 'Other' };

export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = {
  submitted: 'Submitted',
  paid: 'Paid by scheme',
  part_paid: 'Part paid',
  rejected: 'Rejected',
};
export const CLAIM_STATUS_TONE: Record<ClaimStatus, 'grey' | 'amber' | 'red' | 'green'> = {
  submitted: 'grey',
  paid: 'green',
  part_paid: 'amber',
  rejected: 'red',
};

/** What the scheme has paid against a claim so far. */
export function claimPaidCents(claim: Pick<Claim, 'id'>, payments: Pick<Payment, 'claim_id' | 'amount_cents'>[]): number {
  return payments.filter((p) => p.claim_id === claim.id).reduce((s, p) => s + Number(p.amount_cents), 0);
}

/**
 * Who owes what on a medical aid invoice: the scheme pays some or all; the patient owes the shortfall.
 * `schemeOutstanding` is what's still expected from schemes on open (submitted) claims.
 */
export function accountSplit(totalCents: number, payments: Pick<Payment, 'payer' | 'amount_cents' | 'claim_id'>[], claims: Pick<Claim, 'id' | 'status' | 'claimed_cents'>[]) {
  const schemePaid = payments.filter((p) => p.payer === 'medical_aid').reduce((s, p) => s + Number(p.amount_cents), 0);
  const patientPaid = payments.filter((p) => p.payer === 'patient').reduce((s, p) => s + Number(p.amount_cents), 0);
  const schemeOutstanding = claims
    .filter((c) => c.status === 'submitted')
    .reduce((s, c) => s + Math.max(0, Number(c.claimed_cents) - claimPaidCents(c, payments as Pick<Payment, 'claim_id' | 'amount_cents'>[])), 0);
  const balance = totalCents - schemePaid - patientPaid;
  const patientOwes = Math.max(0, balance - schemeOutstanding);
  return { schemePaid, patientPaid, schemeOutstanding: Math.min(schemeOutstanding, Math.max(0, balance)), balance, patientOwes };
}

/** "INV-0001.pdf" */
export function invoiceFileName(number: string): string {
  return `${number.replace(/[^\w.-]+/g, '_')}.pdf`;
}

/** The message sent with an invoice. */
export function invoiceShareText(opts: { firstName: string; number: string; amountCents: number; practiceName: string; taxInvoice: boolean }): string {
  const amount = plainSpaces(formatZAR(opts.amountCents));
  const kind = opts.taxInvoice ? 'tax invoice' : 'invoice';
  return `Hi ${opts.firstName}, please find ${kind} ${opts.number} for ${amount} attached. Kind regards, ${opts.practiceName}.`;
}
