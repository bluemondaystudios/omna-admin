// "Download everything": every table as JSON, every receipt photo, a PDF of every issued or void invoice,
// and (when the doctor makes it) the clinical records and patient documents. This ZIP is the practice's own copy.

import { invoiceFileName } from '../billing';
import type { InvoiceWithDetails } from '../types';
import type { ZipEntry } from './zip';

export const BACKUP_TABLES = [
  'practice_settings', 'staff', 'schemes', 'patients', 'medical_aid_memberships', 'encounters', 'appointments',
  'invoices', 'invoice_lines', 'claims', 'payments', 'expenses', 'billing_items', 'exercises', 'referrers', 'funders', 'authorisations', 'cases', 'audit_log', 'access_log',
] as const;
export type BackupTable = (typeof BACKUP_TABLES)[number];

export interface RestrictedData {
  includes_clinical: boolean;
  documents: { id: string; storage_path: string; kind: string; title: string }[];
  patient_clinical: Record<string, unknown>[] | null;
  clinical_notes: Record<string, unknown>[] | null;
  /** Older databases (before migration 0008) don't send these */
  treatment_plans?: Record<string, unknown>[] | null;
  outcome_measures?: Record<string, unknown>[] | null;
  home_programmes?: Record<string, unknown>[] | null;
  home_programme_items?: Record<string, unknown>[] | null;
  report_letters?: Record<string, unknown>[] | null;
  case_conferences?: Record<string, unknown>[] | null;
  case_actions?: Record<string, unknown>[] | null;
  funder_reports?: Record<string, unknown>[] | null;
}

export interface BackupData {
  tables: Record<BackupTable, Record<string, unknown>[]>;
  restricted: RestrictedData;
  invoices: InvoiceWithDetails[];
}

export interface BackupDeps {
  invoicePdf: (inv: InvoiceWithDetails) => Uint8Array;
  receipt: (path: string) => Promise<Uint8Array | null>;
  /** Patient document bytes; omitted when documents aren't included. */
  patientFile?: (path: string) => Promise<Uint8Array | null>;
}

export function backupEntries(root: string, data: BackupData, deps: BackupDeps, meta: { generatedAt: Date; appVersion: string }): ZipEntry[] {
  const receiptPaths = [...new Set(data.tables.expenses.map((e) => e.receipt_path).filter((p): p is string => typeof p === 'string' && p !== ''))].sort();
  const missing: string[] = [];
  const counts: Record<string, number> = Object.fromEntries(BACKUP_TABLES.map((t) => [t, data.tables[t].length]));
  counts.documents = data.restricted.documents.length;
  if (data.restricted.includes_clinical) {
    counts.patient_clinical = data.restricted.patient_clinical?.length ?? 0;
    counts.clinical_notes = data.restricted.clinical_notes?.length ?? 0;
    counts.treatment_plans = data.restricted.treatment_plans?.length ?? 0;
    counts.outcome_measures = data.restricted.outcome_measures?.length ?? 0;
    counts.home_programmes = data.restricted.home_programmes?.length ?? 0;
    counts.home_programme_items = data.restricted.home_programme_items?.length ?? 0;
    counts.report_letters = data.restricted.report_letters?.length ?? 0;
    counts.case_conferences = data.restricted.case_conferences?.length ?? 0;
    counts.case_actions = data.restricted.case_actions?.length ?? 0;
    counts.funder_reports = data.restricted.funder_reports?.length ?? 0;
  }
  const json = {
    format: 'omnacare-records-backup', version: 1, generated_at: meta.generatedAt.toISOString(), app_version: meta.appVersion,
    includes_clinical: data.restricted.includes_clinical, row_counts: counts,
    tables: {
      ...data.tables,
      documents: data.restricted.documents,
      ...(data.restricted.includes_clinical ? {
        patient_clinical: data.restricted.patient_clinical, clinical_notes: data.restricted.clinical_notes,
        treatment_plans: data.restricted.treatment_plans ?? [], outcome_measures: data.restricted.outcome_measures ?? [],
        home_programmes: data.restricted.home_programmes ?? [], home_programme_items: data.restricted.home_programme_items ?? [],
        report_letters: data.restricted.report_letters ?? [],
        case_conferences: data.restricted.case_conferences ?? [], case_actions: data.restricted.case_actions ?? [],
        funder_reports: data.restricted.funder_reports ?? [],
      } : {}),
    },
  };
  const entries: ZipEntry[] = [{ path: `${root}/data.json`, data: JSON.stringify(json, null, 2) }];
  for (const inv of [...data.invoices].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))) {
    if (inv.number) entries.push({ path: `${root}/invoices/${invoiceFileName(inv.number)}`, data: async () => deps.invoicePdf(inv) });
  }
  const fetchInto = (folder: string, path: string, get: (p: string) => Promise<Uint8Array | null>): ZipEntry => ({
    path: `${root}/${folder}/${path}`,
    data: async () => {
      const bytes = await get(path).catch(() => null);
      if (!bytes) missing.push(`${folder}/${path}`);
      return bytes;
    },
  });
  for (const p of receiptPaths) entries.push(fetchInto('receipts', p, deps.receipt));
  if (deps.patientFile) for (const d of data.restricted.documents) entries.push(fetchInto('patient-files', d.storage_path, deps.patientFile));

  entries.push({
    path: `${root}/README.txt`,
    data: async () => new TextEncoder().encode([
      'Omnacare Administrative: full backup',
      `Made: ${meta.generatedAt.toLocaleString('en-ZA', { dateStyle: 'long', timeStyle: 'short' })}`,
      '',
      '  data.json       Every record: settings, staff, patients, medical aid, visits, appointments, invoices',
      '                  and lines, claims, payments, expenses (deleted ones included), the price list, the change',
      '                  log and the access log. Amounts are in cents (61550 = R 615,50).',
      data.restricted.includes_clinical
        ? '                  Includes the clinical summaries, every signed clinical note, treatment plans, outcome scores,\n' +
          '                  home exercise programmes, report letters, case conferences and funder reports.'
        : '                  Clinical notes, plans, scores, programmes and letters are NOT included: only a clinician who is an admin can back them up.',
      '  invoices/       A PDF of every issued and void invoice, as issued.',
      '  receipts/       Every expense receipt photo, in year/month folders.',
      deps.patientFile ? '  patient-files/  Every patient document, in a folder per patient (see documents in data.json).' : '  (Patient documents were not included in this backup.)',
      '',
      `Rows: ${Object.entries(counts).map(([t, n]) => `${t} ${n}`).join(', ')}`,
      ...(missing.length ? ['', 'MISSING FILES (could not be downloaded):', ...missing.map((m) => `  ${m}`)] : []),
      '',
      'CONFIDENTIAL: this backup contains patients\' personal and health information (POPIA).',
      'Keep it encrypted or locked away, never on a shared computer, and never send it by email or WhatsApp.',
    ].join('\r\n') + '\r\n'),
  });
  return entries;
}
