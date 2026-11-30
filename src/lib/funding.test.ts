import { describe, expect, it } from 'vitest';
import { authTitle, funderReportFileName, needsAttention, requestSummary, usageFraction, usageText } from './funding';
import type { AuthorisationUsage } from './types';

const auth = (p: Partial<AuthorisationUsage>): AuthorisationUsage => ({
  id: Math.random().toString(), patient_id: 'p', patient_name: 'Ruth Ndlovu', file_no: 'OC-00001', funder_id: 'f', funder_name: 'Discovery Health', reference: 'AUTH-1',
  discipline: 'physiotherapy', sessions_authorised: 10, sessions_used: 6, sessions_left: 4, valid_from: '2026-11-01', valid_to: '2027-01-31',
  case_manager_name: null, case_manager_email: null, case_manager_phone: null, notes: null, cancelled_at: null, cancel_reason: null, status: 'active', ...p,
});

describe('funding', () => {
  it('words usage and titles', () => {
    expect(usageText(auth({}))).toBe('6 of 10 sessions used · 4 left · to 31 Jan 2027');
    expect(usageText(auth({ sessions_used: 12, sessions_left: -2 }))).toBe('12 of 10 sessions used · 2 over · to 31 Jan 2027');
    expect(usageFraction(auth({ sessions_used: 12 }))).toBe(1);
    expect(authTitle(auth({ discipline: 'speech_audiology' }))).toBe('Speech therapy & audiology · Discovery Health · AUTH-1');
  });
  it('lists what needs attention, used up first', () => {
    const list = needsAttention([auth({ status: 'active' }), auth({ status: 'expiring', reference: 'E' }), auth({ status: 'used_up', reference: 'U' }), auth({ status: 'running_low', reference: 'L' }), auth({ status: 'cancelled' })]);
    expect(list.map((a) => a.reference)).toEqual(['U', 'L', 'E']);
  });
  it('sums up the sessions requested', () => {
    expect(requestSummary({ physiotherapy: { request_sessions: 6 }, speech_therapy: { request_sessions: 4 }, audiology: { request_sessions: null } })).toBe('6 physiotherapy and 4 speech therapy sessions');
    expect(requestSummary({ physiotherapy: { request_sessions: 0 } })).toBeNull();
    expect(funderReportFileName('Ruth', 'Ndlovu', '2026-11-30')).toBe('Funder-report-Ruth-Ndlovu-2026-11-30.pdf');
  });
});
