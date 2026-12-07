import type { StaffRole } from './roles';

export interface Patient {
  id: string;
  file_no: string | null;
  first_name: string;
  last_name: string;
  preferred_name: string | null;
  id_number: string | null;
  passport_no: string | null;
  date_of_birth: string | null;
  sex: 'female' | 'male' | 'other' | null;
  phone: string | null;
  alt_phone: string | null;
  email: string | null;
  address: string | null;
  language: string | null;
  next_of_kin_name: string | null;
  next_of_kin_phone: string | null;
  next_of_kin_relationship: string | null;
  admin_notes: string | null;
  referrer_id: string | null;
  /** Phase 4 (migration 0016) */
  town?: string | null;
  payment_type?: 'medical_aid' | 'cash' | 'eft' | null;
  cash_rate_cents?: number | null;
  archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface Scheme {
  id: string;
  name: string;
  active: boolean;
}

export interface Membership {
  id: string;
  patient_id: string;
  scheme_id: string;
  plan: string | null;
  member_no: string;
  dependant_code: string | null;
  is_main_member: boolean;
  main_member_name: string | null;
  main_member_id_number: string | null;
  main_member_phone: string | null;
  valid_from: string | null;
  valid_to: string | null;
  created_at: string;
}

export type DocumentKind =
  | 'id_document' | 'medical_aid_card' | 'consent_form' | 'authorisation_letter' | 'ma_application' | 'other_admin'
  | 'clinical_info_sheet' | 'lab_result' | 'referral_letter' | 'script' | 'scanned_note' | 'imaging' | 'sick_note' | 'other_clinical';

export interface PatientDocument {
  id: string;
  patient_id: string;
  encounter_id: string | null;
  kind: DocumentKind;
  title: string;
  document_date: string | null;
  storage_path: string;
  mime_type: string;
  size_bytes: number | null;
  uploaded_by: string;
  uploaded_at: string;
}

export interface PracticeSettings {
  id: 1;
  practice_name: string;
  legal_name: string | null;
  practice_no: string | null;
  registration_no: string | null;
  address: string;
  phone: string;
  alt_phone: string | null;
  email: string;
  bank_name: string | null;
  account_name: string | null;
  account_no: string | null;
  branch_code: string | null;
  account_type: string | null;
  vat_registered: boolean;
  vat_no: string | null;
  vat_rate_bp: number;
  file_prefix: string;
  invoice_prefix: string;
  payment_terms_days: number;
  invoice_footer: string | null;
  financial_year_start_month: number;
  idle_sign_out_minutes: number;
  last_backup_at: string | null;
  require_mfa?: boolean;
  diary_start?: string;
  diary_end?: string;
  slot_minutes?: number;
  /** Billing, expenses and the tax pack are shown only when on (migration 0016; Omnacare: off) */
  use_accounting?: boolean;
  icd10_source?: string | null;
  icd10_imported_at?: string | null;
  updated_at: string;
}

export interface StaffMember {
  user_id: string;
  display_name: string;
  role: StaffRole;
  is_admin: boolean;
  hpcsa_no: string | null;
  active: boolean;
  email: string | null;
  is_me: boolean;
  discipline: string | null;
  job_title: string | null;
}

export type EncounterKind = 'in_person' | 'home_visit' | 'virtual' | 'telephonic';

export interface Encounter {
  id: string;
  patient_id: string;
  seen_at: string;
  kind: EncounterKind;
  reason: string | null;
  clinician_id: string | null;
  created_at: string;
}

export interface ClinicalNote {
  id: string;
  patient_id: string;
  encounter_id: string | null;
  amends_note_id: string | null;
  body: string;
  icd10_codes: string[];
  author: string;
  author_name: string | null;
  author_discipline?: string | null;
  created_at: string;
  updated_at: string;
  signed_at: string | null;
}

export interface ClinicalSummary {
  patient_id: string;
  allergies: string | null;
  chronic_conditions: string | null;
  current_medication: string | null;
  updated_at: string;
}

export interface ClinicalRecord {
  summary: ClinicalSummary | null;
  notes: ClinicalNote[];
  plans: TreatmentPlan[];
  measures: OutcomeMeasure[];
  programmes: HomeProgramme[];
  letters: ReportLetter[];
  conferences?: CaseConference[];
  funder_reports?: FunderReport[];
}

export interface AccessLogEntry {
  id: number;
  at: string;
  actor: string;
  patient_id: string;
  action: 'view_clinical_record' | 'view_documents' | 'open_document';
  detail: string | null;
  patients: { first_name: string; last_name: string; file_no: string | null } | null;
}

// ---------------------------------------------------------------------------
// Billing
// ---------------------------------------------------------------------------

export type InvoiceStatusDb = 'draft' | 'issued' | 'void';
export type BillTo = 'patient' | 'medical_aid';
export type PaymentMethod = 'eft' | 'cash' | 'card' | 'other';
export type Payer = 'patient' | 'medical_aid';
export type ClaimStatus = 'submitted' | 'paid' | 'part_paid' | 'rejected';

export interface Invoice {
  id: string;
  seq: number | null;
  number: string | null;
  status: InvoiceStatusDb;
  patient_id: string;
  encounter_id: string | null;
  bill_to: BillTo;
  membership_id: string | null;
  patient_snapshot: Patient | null;
  membership_snapshot: (Membership & { scheme_name: string }) | null;
  seller_snapshot: PracticeSettings | null;
  issue_date: string | null;
  due_date: string | null;
  notes: string | null;
  vat_rate_bp: number;
  subtotal_cents: number;
  vat_cents: number;
  total_cents: number;
  void_reason: string | null;
  voided_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface InvoiceLine {
  id: string;
  invoice_id: string;
  position: number;
  service_date: string | null;
  description: string;
  tariff_code: string | null;
  icd10_codes: string[];
  nappi_code: string | null;
  quantity: number;
  unit_price_cents: number;
  amount_cents: number;
}

export interface Payment {
  id: string;
  invoice_id: string;
  payer: Payer;
  claim_id: string | null;
  paid_on: string;
  amount_cents: number;
  method: PaymentMethod;
  reference: string | null;
  notes: string | null;
  created_at: string;
}

export interface Claim {
  id: string;
  invoice_id: string;
  membership_id: string;
  submitted_on: string;
  claimed_cents: number;
  status: ClaimStatus;
  scheme_reference: string | null;
  rejection_reason: string | null;
  notes: string | null;
  created_at: string;
}

export interface InvoiceWithDetails extends Invoice {
  invoice_lines: InvoiceLine[];
  payments: Payment[];
  claims: Claim[];
}

export interface InvoiceBalance {
  id: string;
  number: string | null;
  status: InvoiceStatusDb;
  patient_id: string;
  patient_name: string;
  file_no: string | null;
  bill_to: BillTo;
  issue_date: string | null;
  due_date: string | null;
  subtotal_cents: number;
  vat_cents: number;
  total_cents: number;
  paid_cents: number;
  scheme_paid_cents: number;
  balance_cents: number;
  is_overdue: boolean | null;
  created_at?: string;
}

export interface BillingItem {
  id: string;
  description: string;
  tariff_code: string | null;
  nappi_code: string | null;
  unit_price_cents: number;
  active: boolean;
  position: number;
}

export interface Expense {
  id: string;
  spent_on: string;
  amount_cents: number;
  vat_cents: number;
  category: import('./expenseCategories').ExpenseCategory;
  supplier: string | null;
  description: string | null;
  payment_method: PaymentMethod;
  receipt_path: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Appointment {
  id: string;
  patient_id: string | null;
  caller_name: string | null;
  caller_phone: string | null;
  starts_at: string;
  duration_minutes: number;
  kind: EncounterKind;
  reason: string | null;
  clinician_id: string | null;
  status: import('./diary').AppointmentStatus;
  source: import('./diary').BookingSource;
  encounter_id: string | null;
  notes: string | null;
  visit_address?: string | null;
  created_at: string;
  patients?: (Pick<Patient, 'first_name' | 'last_name' | 'preferred_name' | 'file_no' | 'phone'> & { address?: string | null }) | null;
}

export type PlanStatus = 'active' | 'completed' | 'discharged';

export interface TreatmentPlan {
  id: string;
  patient_id: string;
  condition: string;
  icd10_codes: string[];
  goals: string | null;
  planned_sessions: number | null;
  started_on: string;
  status: PlanStatus;
  ended_on: string | null;
  outcome_summary: string | null;
  referrer_id: string | null;
  discipline?: string | null;
  author_name?: string | null;
  created_at: string;
  updated_at: string;
  /** Visits since the plan started (until it ended), counted by the database */
  sessions_done: number;
}

export type MeasureKind = 'pain' | 'rom' | 'function';

export interface OutcomeMeasure {
  id: string;
  patient_id: string;
  plan_id: string | null;
  measured_on: string;
  kind: MeasureKind;
  label: string;
  side: 'left' | 'right' | null;
  value: number;
  scale_max: number | null;
  unit: string | null;
  notes: string | null;
  recorded_by: string;
  created_at: string;
}

export interface MeasureInput {
  kind: MeasureKind;
  label: string;
  side: 'left' | 'right' | null;
  value: number;
  scale_max: number | null;
  unit: string | null;
}

export type BodyArea = 'neck' | 'shoulder' | 'elbow_wrist_hand' | 'back' | 'hip' | 'knee' | 'ankle_foot' | 'core' | 'balance' | 'general';

export interface Exercise {
  id: string;
  name: string;
  body_area: BodyArea;
  instructions: string;
  default_sets: number | null;
  default_reps: number | null;
  default_hold_seconds: number | null;
  default_frequency: string | null;
  image_path: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProgrammeItem {
  exercise_id: string | null;
  name: string;
  instructions: string;
  image_path: string | null;
  sets: number | null;
  reps: number | null;
  hold_seconds: number | null;
  frequency: string | null;
  notes: string | null;
}

export interface HomeProgramme {
  id: string;
  patient_id: string;
  plan_id: string | null;
  title: string;
  notes: string | null;
  status: 'active' | 'stopped';
  last_shared_at: string | null;
  created_at: string;
  updated_at: string;
  items: (ProgrammeItem & { id: string; position: number })[];
}

export interface Referrer {
  id: string;
  name: string;
  profession: string | null;
  practice: string | null;
  practice_no: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export type LetterKind = 'progress' | 'discharge';
export type LetterTextKey = 'to_note' | 'findings' | 'treatment' | 'progress' | 'recommendations';

export interface LetterScore {
  kind: MeasureKind;
  label: string;
  side: 'left' | 'right' | null;
  unit: string | null;
  first_value: number;
  first_on: string;
  last_value: number;
  last_on: string;
  count: number;
}

/** Everything a letter prints, frozen when it was written */
export interface LetterSnapshot {
  practice: { practice_name: string; practice_no: string | null; address: string | null; phone: string | null; email: string | null };
  author: { name: string; hpcsa_no: string | null; discipline?: string | null; job_title?: string | null } | null;
  patient: { first_name: string; last_name: string; file_no: string | null; date_of_birth: string | null; id_number: string | null };
  referrer: Omit<Referrer, 'active' | 'created_at' | 'updated_at'> | null;
  plan: {
    condition: string; discipline?: string | null; icd10_codes: string[]; goals: string | null; planned_sessions: number | null; started_on: string;
    status: PlanStatus; ended_on: string | null; outcome_summary: string | null; sessions_done: number;
    first_visit: string | null; last_visit: string | null;
  } | null;
  scores: LetterScore[];
  text: Partial<Record<LetterTextKey, string>>;
}

export interface ReportLetter {
  id: string;
  patient_id: string;
  plan_id: string | null;
  referrer_id: string | null;
  kind: LetterKind;
  letter_date: string;
  snapshot: LetterSnapshot;
  author: string;
  created_at: string;
  last_sent_at: string | null;
}

export interface CaseAction {
  id: string;
  conference_id: string;
  patient_id: string;
  position: number;
  description: string;
  discipline: string | null;
  assigned_to: string | null;
  assigned_name: string | null;
  due_on: string | null;
  done_at: string | null;
  done_by: string | null;
}

export interface CaseConference {
  id: string;
  patient_id: string;
  held_on: string;
  attendees: string[];
  attendee_names: string[];
  others: string | null;
  discussion: string;
  decisions: string | null;
  author: string;
  author_name: string | null;
  created_at: string;
  updated_at: string;
  finalised_at: string | null;
  actions: CaseAction[];
}

export interface ActionInput {
  description: string;
  discipline: string | null;
  assigned_to: string | null;
  due_on: string | null;
}

export interface MyAction {
  id: string;
  patient_id: string;
  patient_name: string;
  file_no: string | null;
  description: string;
  discipline: string | null;
  due_on: string | null;
  held_on: string;
}

export type FunderKind = 'medical_aid' | 'case_manager' | 'insurer' | 'hospital' | 'employer' | 'other';

export interface Funder {
  id: string;
  name: string;
  kind: FunderKind;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export type AuthStatus = 'active' | 'running_low' | 'used_up' | 'expiring' | 'expired' | 'not_started' | 'cancelled';

export interface AuthorisationUsage {
  id: string;
  patient_id: string;
  patient_name: string;
  file_no: string | null;
  funder_id: string;
  funder_name: string;
  reference: string | null;
  discipline: string;
  sessions_authorised: number;
  sessions_used: number;
  sessions_left: number;
  valid_from: string;
  valid_to: string;
  case_manager_name: string | null;
  case_manager_email: string | null;
  case_manager_phone: string | null;
  notes: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  status: AuthStatus;
}

export interface AuthorisationInput {
  patient_id: string;
  funder_id: string;
  reference: string | null;
  discipline: string;
  sessions_authorised: number;
  sessions_used_before: number;
  valid_from: string;
  valid_to: string;
  case_manager_name: string | null;
  case_manager_email: string | null;
  case_manager_phone: string | null;
  notes: string | null;
}

export interface FunderReportSnapshot {
  practice: LetterSnapshot['practice'];
  author: LetterSnapshot['author'];
  patient: LetterSnapshot['patient'];
  membership: { scheme: string; plan: string | null; member_no: string; dependant_code: string | null } | null;
  funder: { name: string; kind: FunderKind; contact_person: string | null; phone: string | null; email: string | null };
  authorisations: { reference: string | null; discipline: string; sessions_authorised: number; sessions_used: number; valid_from: string; valid_to: string; case_manager_name: string | null; case_manager_email: string | null }[];
  plans: { discipline: string | null; condition: string; icd10_codes: string[]; goals: string | null; status: PlanStatus; started_on: string; ended_on: string | null; outcome_summary: string | null; author_name: string | null; sessions_in_period: number; scores: LetterScore[] }[];
  text: { summary: string | null; recommendations: string | null; disciplines: Record<string, { progress: string | null; request_sessions: number | null }> };
}

export interface FunderReport {
  id: string;
  patient_id: string;
  funder_id: string;
  period_from: string;
  period_to: string;
  snapshot: FunderReportSnapshot;
  author: string;
  created_at: string;
  last_sent_at: string | null;
}

// ---------------------------------------------------------------------------
// The patient master (phase 4, migration 0016)
// ---------------------------------------------------------------------------

export type PaymentType = 'medical_aid' | 'cash' | 'eft';
export type AssessmentInvoice = 'pending' | 'invoiced' | 'complete';
export type ChecklistKey = 'consent_on' | 'sos_on' | 'fa_on' | 'amtp_draft_on' | 'ma_app_on' | 'amtp_final_on' | 'pmb_submitted_on' | 'auth_received_on';

/** A patient in one discipline, as case_overview() returns it */
export interface CaseRow extends Record<ChecklistKey, string | null> {
  id: string;
  patient_id: string;
  file_no: string | null;
  first_name: string;
  last_name: string;
  sex: Patient['sex'];
  date_of_birth: string | null;
  id_number: string | null;
  address: string | null;
  town: string | null;
  phone: string | null;
  email: string | null;
  payment_type: PaymentType | null;
  cash_rate_cents: number | null;
  patient_archived: boolean;
  referrer_name: string | null;
  scheme_name: string | null;
  plan: string | null;
  member_no: string | null;
  dependant_code: string | null;
  discipline: string;
  therapist_id: string | null;
  therapist_name: string | null;
  start_date: string;
  active: boolean;
  session_minutes: number | null;
  sessions_per_week: number | null;
  diagnosis: string | null;
  icd10_codes: string[];
  authorisation_id: string | null;
  funder_id: string | null;
  funder_name: string | null;
  auth_reference: string | null;
  auth_from: string | null;
  auth_to: string | null;
  auth_status: string | null;
  sessions_allocated: number;
  sessions_previous: number;
  sessions_current: number;
  sessions_total: number;
  sessions_balance: number;
  steps_done: number;
  pct_complete: number;
  commission: boolean;
  assessment_invoice: AssessmentInvoice;
  action_note: string | null;
  updated_at: string;
}

/** What save_case() takes (p) */
export interface CaseInput extends Partial<Record<ChecklistKey, string | null>> {
  discipline: string;
  therapist_id: string | null;
  start_date: string;
  active: boolean;
  session_minutes: number | null;
  sessions_per_week: number | null;
  diagnosis: string | null;
  icd10_codes: string[];
  sessions_allocated: number | null;
  sessions_previous: number;
  commission: boolean;
  assessment_invoice: AssessmentInvoice;
  action_note: string | null;
}

/** The PMB authorisation part of save_case() (p_auth) */
export interface CaseAuthInput {
  funder_id: string;
  reference: string | null;
  valid_from: string;
  valid_to: string;
  sessions_authorised: number;
  sessions_used_before: number;
}
