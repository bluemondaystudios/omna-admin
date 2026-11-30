import { describe, expect, it } from 'vitest';
import { sampleYear } from './fixtures';
import { claimsCsv, expensesCsv, invoicesCsv, packEntries, packReadme, paymentsCsv, summaryCsv, yearReportOf } from './pack';
import { BACKUP_TABLES, backupEntries, type BackupData } from './backup';

describe('tax-year report', () => {
  it('counts money when received, split by patient and medical aid', () => {
    const r = yearReportOf(sampleYear());
    expect(r).toMatchObject({
      receivedCents: 10000 + 61550 + 45000, fromPatientsCents: 10000 + 61550, fromSchemesCents: 45000, paymentCount: 3,
      invoicedCents: 61550 * 2, invoiceCount: 2, voidCount: 1, outstandingAtYearEndCents: (61550 - 10000) + (61550 - 45000), // last year's unpaid balance still counts
      expensesCents: 1315000, inputVatCents: 15000, expenseCount: 2,
    });
    expect(r.byCategory[0]).toEqual({ category: 'rent', cents: 1200000, count: 1 });
    expect(r.netCents).toBe(116550 - 1315000);
  });
});

describe('export pack', () => {
  const data = sampleYear();
  it('writes CSVs Excel opens cleanly', () => {
    const inv = invoicesCsv(data);
    expect(inv.startsWith('﻿number,status')).toBe(true);
    expect(inv).toContain('INV-0002,issued,2026-12-01,2026-12-31,Thandi Example,OC-00001,Discovery Health,615.50,0.00,615.50,450.00,165.50,,INV-0002.pdf');
    expect(inv).toContain('INV-0003,void');
    expect(inv).not.toContain('INV-0000'); // last tax year
    expect(paymentsCsv(data)).toContain('2027-01-10,INV-0002,Thandi Example,Discovery Health,450.00,EFT,Remit 55');
    expect(claimsCsv(data)).toContain('2026-12-02,INV-0002,Thandi Example,Discovery Health,615.50,450.00,Part paid,DH-1,');
    expect(expensesCsv(data)).toContain('2026-11-26,Treatment supplies,Medical Wholesaler,,Card,1150.00,150.00,2026-11-26_medical_supplies_1150.00_e1.jpg');
    expect(summaryCsv(data)).toContain('Received from medical aids,450.00,');
  });
  it('has no diagnosis codes in its CSVs, and says so in the README', () => {
    for (const csv of [invoicesCsv(data), paymentsCsv(data), claimsCsv(data), summaryCsv(data)]) expect(csv).not.toMatch(/I10|E11\.9/);
    expect(packReadme(data, new Date('2026-12-10T10:00:00'))).toContain('WITHOUT diagnosis (ICD-10) codes');
  });
  it('lists every file, README last', async () => {
    const { entries } = packEntries(data, { invoicePdf: () => new Uint8Array([1]), receipt: async () => null });
    const paths = entries.map((e) => e.path);
    expect(paths).toEqual([
      'Omnacare-records-2026-27/summary.csv', 'Omnacare-records-2026-27/invoices.csv', 'Omnacare-records-2026-27/payments.csv',
      'Omnacare-records-2026-27/claims.csv', 'Omnacare-records-2026-27/expenses.csv',
      'Omnacare-records-2026-27/invoices/INV-0001.pdf', 'Omnacare-records-2026-27/invoices/INV-0002.pdf', 'Omnacare-records-2026-27/invoices/INV-0003.pdf',
      'Omnacare-records-2026-27/receipts/2026-11-26_medical_supplies_1150.00_e1.jpg', 'Omnacare-records-2026-27/README.txt',
    ]);
    // A receipt that can't be downloaded is listed in the README
    const receipt = entries.find((e) => e.path.includes('/receipts/'))!;
    expect(await (receipt.data as () => Promise<Uint8Array | null>)()).toBeNull();
    const readme = new TextDecoder().decode((await (entries.at(-1)!.data as () => Promise<Uint8Array>)()));
    expect(readme).toContain('MISSING FILES');
  });
});

describe('backup', () => {
  const empty = Object.fromEntries(BACKUP_TABLES.map((t) => [t, []])) as unknown as BackupData['tables'];
  it('leaves clinical records out unless the doctor makes it', async () => {
    const data: BackupData = { tables: empty, invoices: [], restricted: { includes_clinical: false, documents: [], patient_clinical: null, clinical_notes: null } };
    const entries = backupEntries('B', data, { invoicePdf: () => new Uint8Array(), receipt: async () => null }, { generatedAt: new Date(), appVersion: 't' });
    const json = JSON.parse(entries[0]!.data as string);
    expect(json.includes_clinical).toBe(false);
    expect(json.tables.clinical_notes).toBeUndefined();
    const readme = new TextDecoder().decode(await (entries.at(-1)!.data as () => Promise<Uint8Array>)());
    expect(readme).toContain('Clinical notes, plans, scores, programmes and letters are NOT included');
  });
  it('includes notes and patient files for the doctor', () => {
    const data: BackupData = {
      tables: empty, invoices: [],
      restricted: { includes_clinical: true, documents: [{ id: 'd', storage_path: 'p/d.pdf', kind: 'lab_result', title: 'FBC' }], patient_clinical: [{}], clinical_notes: [{}, {}], treatment_plans: [{}], outcome_measures: [{}, {}, {}] },
    };
    const entries = backupEntries('B', data, { invoicePdf: () => new Uint8Array(), receipt: async () => null, patientFile: async () => new Uint8Array([1]) }, { generatedAt: new Date(), appVersion: 't' });
    const json = JSON.parse(entries[0]!.data as string);
    expect(json.row_counts).toMatchObject({ documents: 1, clinical_notes: 2, patient_clinical: 1, treatment_plans: 1, outcome_measures: 3 });
    expect(json.tables.outcome_measures).toHaveLength(3);
    expect(entries.map((e) => e.path)).toContain('B/patient-files/p/d.pdf');
  });
});
