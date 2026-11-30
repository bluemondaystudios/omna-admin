import { describe, expect, it } from 'vitest';
import { accountSplit, claimPaidCents, invoiceFileName, invoiceShareText, matchesFilter, matchesSearch } from './billing';
import type { InvoiceBalance } from './types';

const row = (o: Partial<InvoiceBalance> = {}): InvoiceBalance => ({
  id: 'i', number: 'INV-0003', status: 'issued', patient_id: 'p', patient_name: 'Thandi Mokoena', file_no: 'OC-00012', bill_to: 'patient',
  issue_date: '2026-11-01', due_date: '2026-12-01', subtotal_cents: 100, vat_cents: 0, total_cents: 100, paid_cents: 0, scheme_paid_cents: 0,
  balance_cents: 100, is_overdue: false, ...o,
});

describe('invoice list filters', () => {
  it('unpaid includes overdue and partly paid', () => {
    expect(matchesFilter(row({ is_overdue: true }), 'unpaid')).toBe(true);
    expect(matchesFilter(row({ paid_cents: 50, balance_cents: 50 }), 'unpaid')).toBe(true);
    expect(matchesFilter(row({ paid_cents: 100, balance_cents: 0 }), 'paid')).toBe(true);
    expect(matchesFilter(row({ status: 'draft', number: null }), 'drafts')).toBe(true);
  });
  it('search by number, name or file number', () => {
    expect(matchesSearch(row(), 'inv3')).toBe(true);
    expect(matchesSearch(row(), '3')).toBe(true);
    expect(matchesSearch(row(), '13')).toBe(false);
    expect(matchesSearch(row(), 'mokoena')).toBe(true);
    expect(matchesSearch(row(), 'oc-00012')).toBe(true);
  });
});

describe('medical aid split', () => {
  it('scheme paid part: the patient owes the shortfall', () => {
    const claims = [{ id: 'c', status: 'part_paid' as const, claimed_cents: 59800 }];
    const pays = [{ payer: 'medical_aid' as const, amount_cents: 45000, claim_id: 'c' }];
    expect(accountSplit(59800, pays, claims)).toEqual({ schemePaid: 45000, patientPaid: 0, schemeOutstanding: 0, balance: 14800, patientOwes: 14800 });
  });
  it('while a claim is still open, the patient owes nothing yet', () => {
    const claims = [{ id: 'c', status: 'submitted' as const, claimed_cents: 59800 }];
    expect(accountSplit(59800, [], claims)).toMatchObject({ schemeOutstanding: 59800, patientOwes: 0 });
  });
  it('a rejected claim leaves it all with the patient', () => {
    const claims = [{ id: 'c', status: 'rejected' as const, claimed_cents: 59800 }];
    expect(accountSplit(59800, [], claims)).toMatchObject({ schemeOutstanding: 0, patientOwes: 59800 });
  });
  it('adds up scheme payments per claim', () => {
    expect(claimPaidCents({ id: 'c' }, [{ claim_id: 'c', amount_cents: 100 }, { claim_id: 'x', amount_cents: 5 }, { claim_id: 'c', amount_cents: 50 }])).toBe(150);
  });
});

describe('sharing', () => {
  it('names the file and writes the message', () => {
    expect(invoiceFileName('INV-0001')).toBe('INV-0001.pdf');
    expect(invoiceShareText({ firstName: 'Thandi', number: 'INV-0001', amountCents: 52000, practiceName: 'Omnacare Multidisciplinary Practice', taxInvoice: false }))
      .toBe('Hi Thandi, please find invoice INV-0001 for R 520,00 attached. Kind regards, Omnacare Multidisciplinary Practice.');
    expect(invoiceShareText({ firstName: 'Thandi', number: 'INV-0002', amountCents: 59800, practiceName: 'Omnacare Multidisciplinary Practice', taxInvoice: true })).toContain('tax invoice INV-0002');
  });
});
