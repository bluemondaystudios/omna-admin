import { describe, expect, it } from 'vitest';
import { CHECKLIST, MASTER_COLUMNS, checklistProgress, filterCases, masterCsv, nextStep, sessionsText } from './cases';
import type { CaseRow } from './types';

const row = (p: Partial<CaseRow>): CaseRow => ({
  id: 'c1', patient_id: 'p1', file_no: 'RB-001', first_name: 'Thandi', last_name: 'Mokoena', sex: 'female', date_of_birth: '1950-03-01', id_number: '5003010000000',
  address: '12 Oak St', town: 'Boksburg', phone: '082 123 4567', email: null, payment_type: 'medical_aid', cash_rate_cents: null, patient_archived: false,
  referrer_name: 'Dr Naidoo', scheme_name: 'Discovery Health', plan: 'Classic', member_no: '12345', dependant_code: '01',
  discipline: 'occupational_therapy', therapist_id: 't1', therapist_name: 'Nurse Test', start_date: '2026-11-01', active: true, session_minutes: 45, sessions_per_week: 2,
  diagnosis: 'CVA', icd10_codes: ['I69.4'], authorisation_id: 'a1', funder_id: 'f1', funder_name: 'Discovery', auth_reference: 'PMB-1', auth_from: '2026-11-01', auth_to: '2027-01-31',
  auth_status: 'active', sessions_allocated: 12, sessions_previous: 2, sessions_current: 3, sessions_total: 5, sessions_balance: 7,
  consent_on: '2026-11-01', sos_on: '2026-11-02', fa_on: null, amtp_draft_on: null, ma_app_on: null, amtp_final_on: null, pmb_submitted_on: null, auth_received_on: null,
  steps_done: 2, pct_complete: 25, commission: true, assessment_invoice: 'pending', action_note: 'Chase FA', updated_at: '2026-12-01T10:00:00Z', ...p,
});

describe('the patient master', () => {
  it('works out the checklist like the sheet (dates filled ÷ 8)', () => {
    expect(checklistProgress({ consent_on: 'x', sos_on: 'x', fa_on: 'x' })).toEqual({ done: 3, pct: 37 });
    expect(checklistProgress({})).toEqual({ done: 0, pct: 0 });
    expect(checklistProgress(Object.fromEntries(CHECKLIST.map((s) => [s.key, '2026-12-01'])))).toEqual({ done: 8, pct: 100 });
    expect(nextStep({ consent_on: 'x', sos_on: 'x' })).toBe('FA');
    expect(nextStep(Object.fromEntries(CHECKLIST.map((s) => [s.key, 'x'])))).toBeNull();
  });

  it('says how many sessions are done and left', () => {
    expect(sessionsText(row({}))).toBe('5 of 12 done · 7 left');
    expect(sessionsText(row({ sessions_total: 14, sessions_balance: -2 }))).toBe('14 of 12 done · 2 over');
    expect(sessionsText(row({ sessions_allocated: 0, sessions_total: 3 }))).toBe('3 done');
  });

  it('filters the list', () => {
    const rows = [row({ id: 'a' }), row({ id: 'b', active: false }), row({ id: 'c', discipline: 'speech_therapy', sessions_balance: 1, assessment_invoice: 'complete' }),
      row({ id: 'd', ...Object.fromEntries(CHECKLIST.map((s) => [s.key, 'x'])), steps_done: 8 })];
    const ids = (r: CaseRow[]) => r.map((x) => x.id);
    expect(ids(filterCases(rows, {}))).toEqual(['a', 'c', 'd']);
    expect(ids(filterCases(rows, { show: 'inactive' }))).toEqual(['b']);
    expect(ids(filterCases(rows, { discipline: 'speech_therapy' }))).toEqual(['c']);
    expect(ids(filterCases(rows, { attention: 'low' }))).toEqual(['c']);
    expect(ids(filterCases(rows, { attention: 'incomplete' }))).toEqual(['a', 'c']);
    expect(ids(filterCases(rows, { attention: 'invoice' }))).toEqual(['a', 'd']);
    expect(ids(filterCases(rows, { search: 'pmb-1', show: 'all' }))).toHaveLength(4);
    expect(ids(filterCases(rows, { search: '0821234' }))).toHaveLength(3);
    expect(ids(filterCases(rows, { search: 'nobody' }))).toEqual([]);
  });

  it('exports in the sheet\'s column order, one row per case', () => {
    const csv = masterCsv([row({})]);
    const [header, line] = csv.replace('﻿', '').trim().split('\r\n');
    expect(header!.split(',').slice(0, 3)).toEqual(['File No.', 'Name', 'Gender']);
    expect(header).toContain('Total Allocated,Previous Comp,Current completed,Total Completed,Balance,Therapist,Consent form');
    expect(header!.endsWith('% Compl,Commission,Assessment invoice,Notes / Actions')).toBe(true);
    expect(line).toContain('RB-001,Thandi Mokoena,Female');
    expect(line).toContain('12,2,3,5,7,Nurse Test');
    expect(line!.endsWith('25%,Yes,Pending,Chase FA')).toBe(true);
    expect(MASTER_COLUMNS).toHaveLength(44); // the sheet's 43 fields plus the medical aid's name
  });
});
