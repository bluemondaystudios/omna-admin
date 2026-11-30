// Made-up records for export tests. Never real people.
import { sampleInvoice, sampleMembership } from '../pdf/testFixtures';
import { financialYear } from '../dates';
import type { YearData } from './pack';

const pay = (o: Record<string, unknown>) => ({ id: 'p', invoice_id: 'i', payer: 'patient' as const, claim_id: null, paid_on: '2026-11-27', amount_cents: 0, method: 'eft' as const, reference: null, notes: null, created_at: '', ...o });

export function sampleYear(): YearData {
  const fy = financialYear('2026-11-30');
  const cash = sampleInvoice({ id: 'i1', seq: 1, number: 'INV-0001', payments: [pay({ id: 'p1', invoice_id: 'i1', amount_cents: 61550, method: 'card' })] });
  const aid = sampleInvoice({
    id: 'i2', seq: 2, number: 'INV-0002', bill_to: 'medical_aid', membership_id: 'm1', membership_snapshot: sampleMembership, issue_date: '2026-12-01', due_date: '2026-12-31',
    payments: [pay({ id: 'p2', invoice_id: 'i2', payer: 'medical_aid', claim_id: 'c1', amount_cents: 45000, paid_on: '2027-01-10', reference: 'Remit 55' })],
    claims: [{ id: 'c1', invoice_id: 'i2', membership_id: 'm1', submitted_on: '2026-12-02', claimed_cents: 61550, status: 'part_paid', scheme_reference: 'DH-1', rejection_reason: null, notes: null, created_at: '' }],
  });
  const voided = sampleInvoice({ id: 'i3', seq: 3, number: 'INV-0003', status: 'void', void_reason: 'Wrong patient', voided_at: '2026-12-05T10:00:00Z', issue_date: '2026-12-05' });
  const lastYear = sampleInvoice({ id: 'i0', seq: 0, number: 'INV-0000', issue_date: '2026-02-20', payments: [pay({ id: 'p0', invoice_id: 'i0', amount_cents: 10000, paid_on: '2026-03-02' })] });
  return {
    fy,
    settings: sampleInvoice().seller_snapshot!,
    invoices: [lastYear, cash, aid, voided],
    expenses: [
      { id: 'e1', spent_on: '2026-11-26', amount_cents: 115000, vat_cents: 15000, category: 'medical_supplies', supplier: 'Medical Wholesaler', description: null, payment_method: 'card', receipt_path: '2026/11/e1.jpg' },
      { id: 'e2', spent_on: '2026-12-01', amount_cents: 1200000, vat_cents: 0, category: 'rent', supplier: 'K90 Centre', description: 'December rent', payment_method: 'eft', receipt_path: null },
    ],
  };
}
