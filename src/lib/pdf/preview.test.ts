// Writes sample PDFs for a visual check. Only runs with PDF_PREVIEW_DIR set:
//   PDF_PREVIEW_DIR=/some/dir npx vitest run src/lib/pdf/preview.test.ts
import { describe, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { buildInvoicePdf } from './invoicePdf';
import { sampleInvoice, sampleMembership, sampleSettings } from './testFixtures';

const dir = process.env.PDF_PREVIEW_DIR;

describe.skipIf(!dir)('PDF preview', () => {
  it('writes samples', () => {
    const logo = `data:image/png;base64,${readFileSync('src/assets/logo.png').toString('base64')}`;
    const save = (name: string, inv: ReturnType<typeof sampleInvoice>) =>
      writeFileSync(`${dir}/${name}.pdf`, Buffer.from(buildInvoicePdf({ invoice: inv, logoDataUrl: logo }).output('arraybuffer')));
    save('cash-paid', sampleInvoice({ payments: [{ id: 'x', invoice_id: 'i1', payer: 'patient', claim_id: null, paid_on: '2026-11-26', amount_cents: 61550, method: 'card', reference: null, notes: null, created_at: '' }] }));
    save('medical-aid-tax-invoice', sampleInvoice({
      number: 'INV-0002', bill_to: 'medical_aid', membership_id: 'm1', membership_snapshot: sampleMembership,
      seller_snapshot: { ...sampleSettings, vat_registered: true, vat_no: '4123456789' }, vat_rate_bp: 1500, subtotal_cents: 61550, vat_cents: 9233, total_cents: 70783,
    }));
    save('void', sampleInvoice({ status: 'void', void_reason: 'Billed to the wrong patient', voided_at: '2026-11-27T10:00:00Z' }));
  });
});
