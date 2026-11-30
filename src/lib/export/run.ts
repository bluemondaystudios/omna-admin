// Browser side of the exports: fetch from Supabase, build the ZIP, save it to the device.
// Loaded only when an export starts (it pulls in the PDF and ZIP libraries).

import logo from '../../assets/logo.png?inline';
import { requireSupabase } from '../supabase';
import type { FinancialYear } from '../dates';
import { todayISO } from '../dates';
import type { InvoiceWithDetails } from '../types';
import { buildInvoicePdf } from '../pdf/invoicePdf';
import { downloadFile } from '../sharePdf';
import { packEntries } from './pack';
import { fetchInvoices, fetchYearData } from './yearData';
import { fetchAll } from './fetchAll';
import { BACKUP_TABLES, backupEntries, type BackupData, type RestrictedData } from './backup';
import { backupName, packName } from './names';
import { buildZip, type ZipProgress } from './zip';

const pdf = (hideDiagnoses: boolean) => (inv: InvoiceWithDetails) => {
  inv.invoice_lines.sort((a, b) => a.position - b.position);
  return new Uint8Array(buildInvoicePdf({ invoice: inv, logoDataUrl: logo, hideDiagnoses }).output('arraybuffer'));
};

const fromBucket = (bucket: string) => async (path: string): Promise<Uint8Array | null> => {
  const { data, error } = await requireSupabase().storage.from(bucket).download(path);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
};

export interface ExportOutcome {
  fileName: string;
  sizeBytes: number;
  includesClinical?: boolean;
}

export async function runExportPack(fy: FinancialYear, onProgress: (p: ZipProgress) => void): Promise<ExportOutcome> {
  const data = await fetchYearData(fy);
  const { entries } = packEntries(data, { invoicePdf: pdf(true), receipt: fromBucket('receipts') });
  const { blob } = await buildZip(entries, onProgress);
  const fileName = `${packName(fy)}.zip`;
  downloadFile(new File([blob], fileName, { type: 'application/zip' }));
  return { fileName, sizeBytes: blob.size };
}

const ORDER: Partial<Record<(typeof BACKUP_TABLES)[number], string>> = {
  practice_settings: 'id', staff: 'user_id', audit_log: 'id', access_log: 'id', invoice_lines: 'invoice_id', schemes: 'name',
};

export async function runBackup(appVersion: string, includeDocuments: boolean, onProgress: (p: ZipProgress) => void): Promise<ExportOutcome> {
  const db = requireSupabase();
  const tables = {} as BackupData['tables'];
  for (const t of BACKUP_TABLES) {
    tables[t] = await fetchAll<Record<string, unknown>>((from, to) => db.from(t).select('*').order(ORDER[t] ?? 'created_at').range(from, to));
  }
  const restricted = await db.rpc('backup_restricted_data');
  if (restricted.error) throw restricted.error;
  const invoices = await fetchInvoices();
  const now = new Date();
  const root = backupName(todayISO(now));
  const entries = backupEntries(
    root,
    { tables, invoices, restricted: restricted.data as RestrictedData },
    { invoicePdf: pdf(false), receipt: fromBucket('receipts'), patientFile: includeDocuments ? fromBucket('patient-files') : undefined },
    { generatedAt: now, appVersion },
  );
  const { blob } = await buildZip(entries, onProgress);
  const fileName = `${root}.zip`;
  downloadFile(new File([blob], fileName, { type: 'application/zip' }));
  const rec = await db.rpc('record_backup');
  if (rec.error) throw rec.error;
  return { fileName, sizeBytes: blob.size, includesClinical: (restricted.data as RestrictedData).includes_clinical };
}
