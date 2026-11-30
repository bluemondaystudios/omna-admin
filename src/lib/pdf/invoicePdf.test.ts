import { describe, expect, it } from 'vitest';
import { buildInvoicePdf, invoiceTotals, membershipLines, patientLines, practiceLines } from './invoicePdf';
import { sampleInvoice, sampleMembership, samplePatient, sampleSettings } from './testFixtures';

// Uncompressed output keeps the text readable, so the tests can look for it.
const text = (inv: ReturnType<typeof sampleInvoice>) => buildInvoicePdf({ invoice: inv, compress: false }).output();

describe('buildInvoicePdf', () => {
  it('says INVOICE (never TAX INVOICE or VAT) when the practice is not VAT-registered', () => {
    const t = text(sampleInvoice());
    expect(t).toContain('(INVOICE)');
    expect(t).not.toMatch(/TAX INVOICE|VAT/);
    expect(t).toContain('INV-0001');
    expect(t).toContain('Practice no. 0123456');
    expect(t).toContain('I10');
  });
  it('says TAX INVOICE with the VAT number and VAT line when VAT-registered at issue', () => {
    const t = text(sampleInvoice({
      seller_snapshot: { ...sampleSettings, vat_registered: true, vat_no: '4123456789' },
      vat_rate_bp: 1500, subtotal_cents: 52000, vat_cents: 7800, total_cents: 59800,
    }));
    expect(t).toContain('TAX INVOICE');
    expect(t).toContain('VAT no. 4123456789');
    expect(t).toContain('VAT \\(15%\\)');
    expect(t).toContain('R 598,00');
  });
  it('shows the medical aid block on a medical aid invoice', () => {
    const t = text(sampleInvoice({ bill_to: 'medical_aid', membership_id: 'm1', membership_snapshot: sampleMembership }));
    expect(t).toContain('Discovery Health');
    expect(t).toContain('Member no. 123456789');
  });
  it('stamps PAID when fully paid, and VOID with the reason when voided', () => {
    const paid = sampleInvoice({ payments: [{ id: 'x', invoice_id: 'i1', payer: 'patient', claim_id: null, paid_on: '2026-11-27', amount_cents: 61550, method: 'card', reference: null, notes: null, created_at: '' }] });
    expect(text(paid)).toContain('(PAID)');
    const v = text(sampleInvoice({ status: 'void', void_reason: 'Wrong patient', voided_at: '2026-11-27T10:00:00Z' }));
    expect(v).toContain('VOID: Wrong patient');
  });
  it("leaves out the ICD-10 codes on the accountant's copy", () => {
    const t = buildInvoicePdf({ invoice: sampleInvoice(), compress: false, hideDiagnoses: true }).output();
    expect(t).not.toContain('ICD-10');
    expect(t).not.toContain('(I10)');
    expect(t).toContain('GP consultation');
  });
  it('refuses drafts', () => {
    expect(() => buildInvoicePdf({ invoice: sampleInvoice({ status: 'draft', number: null, issue_date: null }) })).toThrow();
  });
});

describe('blocks and totals', () => {
  it('lists practice, patient and medical aid details', () => {
    expect(practiceLines(sampleSettings)).toContain('Practice no. 0123456');
    expect(practiceLines({ ...sampleSettings, vat_registered: false, vat_no: '41' })).not.toContain('VAT no. 41');
    expect(patientLines(samplePatient)).toEqual(expect.arrayContaining(['Thandi Example', 'File no. OC-00001', 'ID 8001010009082']));
    expect(membershipLines({ ...sampleMembership, is_main_member: false, main_member_name: 'Sipho Example' }, samplePatient)).toContain('Main member: Sipho Example');
  });
  it('works out paid and balance', () => {
    const t = invoiceTotals(sampleInvoice({ payments: [{ id: 'x', invoice_id: 'i1', payer: 'medical_aid', claim_id: null, paid_on: '2026-11-27', amount_cents: 50000, method: 'eft', reference: null, notes: null, created_at: '' }] }));
    expect(t).toMatchObject({ totalCents: 61550, paidCents: 50000, balanceCents: 11550, paidOn: null });
  });
});
