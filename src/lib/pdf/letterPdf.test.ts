import { describe, expect, it } from 'vitest';
import { buildLetterPdf } from './letterPdf';
import type { LetterSnapshot } from '../types';

export const sampleSnapshot = (over: Partial<LetterSnapshot> = {}): LetterSnapshot => ({
  practice: { practice_name: 'Omnacare Multidisciplinary Practice', practice_no: '1204459', address: 'K90 Centre, Boksburg', phone: '076 034 4131', email: 'k@example.com' },
  author: { name: 'Faatimah Essop', hpcsa_no: 'PT 0123456' },
  patient: { first_name: 'Thabo', last_name: 'Molefe', file_no: 'OC-00001', date_of_birth: '1990-04-12', id_number: null },
  referrer: { id: 'r', name: 'Dr A.H. Narotam', profession: 'GP', practice: 'Vitastar Medical Centre', practice_no: null, phone: null, email: 'dr@example.com', address: null },
  plan: { condition: 'Right ACL reconstruction', icd10_codes: ['S83.5'], goals: 'Return to football', planned_sessions: 10, started_on: '2026-10-01', status: 'discharged',
    ended_on: '2026-11-30', outcome_summary: 'Full range, pain-free stairs.', sessions_done: 9, first_visit: '2026-10-01', last_visit: '2026-11-30' },
  scores: [{ kind: 'pain', label: 'Pain', side: null, unit: '/10', first_value: 7, first_on: '2026-10-01', last_value: 1, last_on: '2026-11-30', count: 6 }],
  text: { treatment: 'Progressive strengthening and gait retraining.', recommendations: 'Continue the home programme for 6 weeks.' },
  ...over,
});

describe('buildLetterPdf', () => {
  it('prints a discharge letter from the snapshot', () => {
    const t = buildLetterPdf({ kind: 'discharge', letterDate: '2026-11-30', snapshot: sampleSnapshot(), compress: false }).output();
    expect(t).toContain('Discharge report: Thabo Molefe');
    expect(t).toContain('Dear Dr Narotam');
    expect(t).toContain('has now been discharged');
    expect(t).toContain('ICD-10 S83.5');
    expect(t).toContain('9 sessions \\(of 10 planned\\)');
    expect(t).toContain('Improved by 6');
    expect(t).toContain('Full range, pain-free stairs.');
    expect(t).toContain('HPCSA PT 0123456');
    expect(t).toContain('Clinician');   // no discipline or title on this author
    expect(t).toContain('Confidential');
    expect(t).not.toContain('Return to football');   // goals are for progress reports
  });
  it('works without a referrer or a plan', () => {
    const t = buildLetterPdf({ kind: 'progress', letterDate: '2026-11-30', snapshot: sampleSnapshot({ referrer: null, plan: null, scores: [] }), compress: false }).output();
    expect(t).toContain('Dear Colleague');
    expect(t).toContain("progress report on Thabo's care");
    expect(t).toContain('Progress report: Thabo Molefe');
  });
  it('names the discipline and signs with the job title', () => {
    const snap = sampleSnapshot({ author: { name: 'Faatimah Essop', hpcsa_no: null, discipline: 'speech_audiology', job_title: null } });
    snap.plan = { ...snap.plan!, discipline: 'speech_audiology' };
    const t = buildLetterPdf({ kind: 'discharge', letterDate: '2026-11-30', snapshot: snap, compress: false }).output();
    expect(t).toContain('discharged from speech therapy and audiology');
    expect(t).toContain('Speech Therapist & Audiologist');
    const none = sampleSnapshot();
    none.plan = { ...none.plan!, sessions_done: 0 };
    expect(buildLetterPdf({ kind: 'progress', letterDate: '2026-11-30', snapshot: none, compress: false }).output()).not.toContain('0 sessions');
  });
});
