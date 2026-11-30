import { describe, expect, it } from 'vitest';
import { buildFunderReportPdf } from './funderReportPdf';
import type { FunderReportSnapshot } from '../types';

const snap = (): FunderReportSnapshot => ({
  practice: { practice_name: 'Omnacare Multidisciplinary Practice', practice_no: null, address: 'K90 Centre, Boksburg', phone: '076 034 4131', email: 'info@omnacare.co.za' },
  author: { name: 'Faatimah Essop', hpcsa_no: null, discipline: 'speech_audiology', job_title: null },
  patient: { first_name: 'Ruth', last_name: 'Ndlovu', file_no: 'OC-00001', date_of_birth: '1948-03-02', id_number: null },
  membership: { scheme: 'Discovery Health', plan: 'Classic', member_no: '123456789', dependant_code: '00' },
  funder: { name: 'Discovery case management', kind: 'case_manager', contact_person: 'Ms Pillay', phone: null, email: 'cm@example.com' },
  authorisations: [{ reference: 'AUTH-123', discipline: 'physiotherapy', sessions_authorised: 10, sessions_used: 8, valid_from: '2026-11-01', valid_to: '2027-01-31', case_manager_name: 'Ms Pillay', case_manager_email: null }],
  plans: [
    { discipline: 'physiotherapy', condition: 'Left hemiplegia after stroke', icd10_codes: ['I69.4'], goals: 'Walk 50 m with a frame\nStairs with one rail', status: 'active', started_on: '2026-11-01', ended_on: null, outcome_summary: null, author_name: 'Dr A.H. Narotam', sessions_in_period: 8,
      scores: [{ kind: 'function', label: 'Berg', side: null, unit: '/56', first_value: 30, first_on: '2026-11-02', last_value: 42, last_on: '2026-11-27', count: 3 }] },
    { discipline: 'speech_audiology', condition: 'Dysphagia', icd10_codes: [], goals: null, status: 'active', started_on: '2026-11-01', ended_on: null, outcome_summary: null, author_name: 'Faatimah Essop', sessions_in_period: 5, scores: [] },
  ],
  text: { summary: 'Good progress at home.', recommendations: 'Continue for four weeks.', disciplines: { physiotherapy: { progress: 'Walking 20 m with a frame.', request_sessions: 6 }, speech_audiology: { progress: 'Soft diet.', request_sessions: 4 } } },
});

describe('buildFunderReportPdf', () => {
  it('prints every discipline, the authorisations and the request', () => {
    const t = buildFunderReportPdf({ periodFrom: '2026-11-01', periodTo: '2026-11-30', createdOn: '2026-11-30', snapshot: snap(), compress: false }).output();
    for (const want of ['Rehabilitation progress report', 'Discovery case management', 'Attention: Ms Pillay', 'Member no. 123456789', '1 Nov 2026 to 30 Nov 2026',
      'AUTH-123', '8 / 10', 'Physiotherapy', 'Speech therapy & audiology', 'Left hemiplegia after stroke \\(ICD-10 I69.4\\)', 'Improved by 12',
      'Walking 20 m with a frame.', 'Requested: 6 further sessions', 'We kindly request authorisation for 6 physiotherapy and 4 speech therapy & audiology sessions.',
      'Speech Therapist & Audiologist', 'Confidential']) {
      expect(t).toContain(want);
    }
  });
});
