// Example invoice data for tests and previews only. Made-up people; never real records.
import type { InvoiceWithDetails, Membership, Patient, PracticeSettings } from '../types';

export const sampleSettings: PracticeSettings = {
  id: 1, practice_name: 'Omnacare Multidisciplinary Practice', legal_name: null, practice_no: '0123456', registration_no: null,
  address: 'K90 Centre, Suite N5B, Cnr North Rand & Rondebult Rd, Jansen Park, Boksburg, 1459', phone: '076 034 4131', alt_phone: null,
  email: 'info@omnacare.co.za', bank_name: 'Example Bank', account_name: 'Omnacare Multidisciplinary Practice', account_no: '0000000000', branch_code: '000000',
  account_type: 'Cheque', vat_registered: false, vat_no: null, vat_rate_bp: 1500, file_prefix: 'OC-', invoice_prefix: 'INV-', payment_terms_days: 30,
  invoice_footer: 'Rehabilitation. Real Recovery.', financial_year_start_month: 3, idle_sign_out_minutes: 15, last_backup_at: null,
  updated_at: '2026-11-01T00:00:00Z',
};

export const samplePatient: Patient = {
  id: 'p1', file_no: 'OC-00001', first_name: 'Thandi', last_name: 'Example', preferred_name: null, id_number: '8001010009082', passport_no: null,
  date_of_birth: '1980-01-01', sex: 'female', phone: '082 000 0001', alt_phone: null, email: null, address: '1 Example Street, Boksburg',
  language: null, next_of_kin_name: null, next_of_kin_phone: null, next_of_kin_relationship: null, admin_notes: null, referrer_id: null, archived: false,
  created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z',
};

export const sampleMembership: Membership & { scheme_name: string } = {
  id: 'm1', patient_id: 'p1', scheme_id: 's1', scheme_name: 'Discovery Health', plan: 'Classic Saver', member_no: '123456789', dependant_code: '00',
  is_main_member: true, main_member_name: null, main_member_id_number: null, main_member_phone: null, valid_from: null, valid_to: null, created_at: '',
};

export function sampleInvoice(o: Partial<InvoiceWithDetails> = {}): InvoiceWithDetails {
  return {
    id: 'i1', seq: 1, number: 'INV-0001', status: 'issued', patient_id: 'p1', encounter_id: null, bill_to: 'patient', membership_id: null,
    patient_snapshot: samplePatient, membership_snapshot: null, seller_snapshot: sampleSettings, issue_date: '2026-11-26', due_date: '2026-12-26',
    notes: null, vat_rate_bp: 0, subtotal_cents: 61550, vat_cents: 0, total_cents: 61550, void_reason: null, voided_at: null,
    created_at: '2026-11-26T08:00:00Z', updated_at: '2026-11-26T08:00:00Z',
    invoice_lines: [
      { id: 'l1', invoice_id: 'i1', position: 1, service_date: '2026-11-26', description: 'GP consultation', tariff_code: '0190', icd10_codes: ['I10'], nappi_code: null, quantity: 1, unit_price_cents: 52000, amount_cents: 52000 },
      { id: 'l2', invoice_id: 'i1', position: 2, service_date: '2026-11-26', description: 'Blood glucose test', tariff_code: '4057', icd10_codes: ['E11.9'], nappi_code: null, quantity: 1, unit_price_cents: 9550, amount_cents: 9550 },
    ],
    payments: [],
    claims: [],
    ...o,
  };
}
