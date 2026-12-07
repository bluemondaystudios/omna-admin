// The patient master: one case per patient per discipline, its 8-step status checklist, filters, and the Excel export
// laid out like the practice's own spreadsheet.
import { disciplineLabel } from './disciplines';
import { toCsv, type Cell } from './export/csv';
import { centsToDecimal } from './money';
import type { AssessmentInvoice, CaseRow, ChecklistKey, PaymentType } from './types';

/** The status steps, in order, as on the sheet. */
export const CHECKLIST: { key: ChecklistKey; label: string; short: string }[] = [
  { key: 'consent_on', label: 'Consent form', short: 'Consent' },
  { key: 'sos_on', label: 'SOS', short: 'SOS' },
  { key: 'fa_on', label: 'FA', short: 'FA' },
  { key: 'amtp_draft_on', label: 'AMTP draft', short: 'AMTP draft' },
  { key: 'ma_app_on', label: 'MA application form', short: 'MA app' },
  { key: 'amtp_final_on', label: 'AMTP final', short: 'AMTP final' },
  { key: 'pmb_submitted_on', label: 'PMB submitted', short: 'PMB sent' },
  { key: 'auth_received_on', label: 'Authorisation received', short: 'Auth in' },
];

export const PAYMENT_LABEL: Record<PaymentType, string> = { medical_aid: 'Medical aid', cash: 'Cash', eft: 'EFT' };
export const ASSESSMENT_LABEL: Record<AssessmentInvoice, string> = { pending: 'Pending', invoiced: 'Invoiced', complete: 'Complete' };

type Steps = Partial<Record<ChecklistKey, string | null>>;

/** Steps done and % complete (whole percent, rounded down, like the database). */
export function checklistProgress(c: Steps): { done: number; pct: number } {
  const done = CHECKLIST.filter((s) => !!c[s.key]).length;
  return { done, pct: Math.floor((done * 100) / CHECKLIST.length) };
}

/** The first step not done yet, or null when all eight are. */
export function nextStep(c: Steps): string | null {
  return CHECKLIST.find((s) => !c[s.key])?.label ?? null;
}

/** "8 of 12 done · 4 left", or "3 done" when nothing was allocated. */
export function sessionsText(c: Pick<CaseRow, 'sessions_allocated' | 'sessions_total' | 'sessions_balance'>): string {
  if (!c.sessions_allocated) return `${c.sessions_total} done`;
  return `${c.sessions_total} of ${c.sessions_allocated} done · ${c.sessions_balance < 0 ? `${-c.sessions_balance} over` : `${c.sessions_balance} left`}`;
}

export type CaseFilter = {
  search?: string;
  discipline?: string;
  therapist?: string;
  show?: 'active' | 'inactive' | 'all';
  attention?: '' | 'incomplete' | 'low' | 'invoice';
};

/** Filters for the master list. "low": 2 or fewer sessions left (or over); "invoice": assessment invoice not complete. */
export function filterCases(rows: CaseRow[], f: CaseFilter): CaseRow[] {
  const q = (f.search ?? '').trim().toLowerCase();
  const digits = q.replace(/\D/g, '');
  return rows.filter((r) => {
    if ((f.show ?? 'active') === 'active' && (!r.active || r.patient_archived)) return false;
    if (f.show === 'inactive' && r.active && !r.patient_archived) return false;
    if (f.discipline && r.discipline !== f.discipline) return false;
    if (f.therapist && r.therapist_id !== f.therapist) return false;
    if (f.attention === 'incomplete' && r.steps_done >= CHECKLIST.length) return false;
    if (f.attention === 'low' && !(r.sessions_allocated > 0 && r.sessions_balance <= 2)) return false;
    if (f.attention === 'invoice' && r.assessment_invoice === 'complete') return false;
    if (!q) return true;
    const text = [r.first_name, r.last_name, r.file_no, r.auth_reference, r.member_no, r.diagnosis].filter(Boolean).join(' ').toLowerCase();
    return text.includes(q) || (digits.length >= 3 && [r.phone, r.id_number].some((v) => (v ?? '').replace(/\D/g, '').includes(digits)));
  });
}

const sexLabel = (s: CaseRow['sex']) => (s === 'female' ? 'Female' : s === 'male' ? 'Male' : s === 'other' ? 'Other' : '');

/** The spreadsheet's columns, in its order, one row per case. */
export const MASTER_COLUMNS: { header: string; value: (r: CaseRow) => Cell }[] = [
  { header: 'File No.', value: (r) => r.file_no },
  { header: 'Name', value: (r) => `${r.first_name} ${r.last_name}` },
  { header: 'Gender', value: (r) => sexLabel(r.sex) },
  { header: 'Date of Birth', value: (r) => r.date_of_birth },
  { header: 'ID Number', value: (r) => r.id_number },
  { header: 'Address', value: (r) => r.address },
  { header: 'Town', value: (r) => r.town },
  { header: 'Contact No.', value: (r) => r.phone },
  { header: 'Email Address', value: (r) => r.email },
  { header: 'Discipline', value: (r) => disciplineLabel(r.discipline) ?? r.discipline },
  { header: 'Start date', value: (r) => r.start_date },
  { header: 'Active', value: (r) => (r.active && !r.patient_archived ? 'Active' : 'Not active') },
  { header: 'Payment type', value: (r) => (r.payment_type ? PAYMENT_LABEL[r.payment_type] : '') },
  { header: 'Cash Rate', value: (r) => (r.cash_rate_cents == null ? '' : centsToDecimal(r.cash_rate_cents)) },
  { header: 'Referral Source', value: (r) => r.referrer_name },
  { header: 'Medical Aid', value: (r) => r.scheme_name },
  { header: 'Medical Aid Plan', value: (r) => r.plan },
  { header: 'Membership Number', value: (r) => r.member_no },
  { header: 'Dep Code', value: (r) => r.dependant_code },
  { header: 'Diagnosis', value: (r) => r.diagnosis },
  { header: 'ICD10 code', value: (r) => r.icd10_codes.join(' ') },
  { header: 'PMB Auth No', value: (r) => r.auth_reference },
  { header: 'From', value: (r) => r.auth_from },
  { header: 'To', value: (r) => r.auth_to },
  { header: 'Session in min', value: (r) => r.session_minutes },
  { header: 'Session / week', value: (r) => r.sessions_per_week },
  { header: 'Total Allocated', value: (r) => r.sessions_allocated || '' },
  { header: 'Previous Comp', value: (r) => r.sessions_previous },
  { header: 'Current completed', value: (r) => r.sessions_current },
  { header: 'Total Completed', value: (r) => r.sessions_total },
  { header: 'Balance', value: (r) => (r.sessions_allocated ? r.sessions_balance : '') },
  { header: 'Therapist', value: (r) => r.therapist_name },
  ...CHECKLIST.map((s) => ({ header: s.label, value: (r: CaseRow) => r[s.key] })),
  { header: '% Compl', value: (r) => `${r.pct_complete}%` },
  { header: 'Commission', value: (r) => (r.commission ? 'Yes' : 'No') },
  { header: 'Assessment invoice', value: (r) => ASSESSMENT_LABEL[r.assessment_invoice] },
  { header: 'Notes / Actions', value: (r) => r.action_note },
];

export function masterCsv(rows: CaseRow[]): string {
  return toCsv(MASTER_COLUMNS.map((c) => c.header), rows.map((r) => MASTER_COLUMNS.map((c) => c.value(r))));
}

export function masterFileName(dateIso: string): string {
  return `Omnacare-patient-master-${dateIso}.csv`;
}
