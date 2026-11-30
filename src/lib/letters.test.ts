import { describe, expect, it } from 'vitest';
import { letterFileName, salutation, scoreRow, sessionsLine } from './letters';

describe('letters', () => {
  it('greets the referrer by title and surname', () => {
    expect(salutation('Dr A.H. Narotam')).toBe('Dear Dr Narotam');
    expect(salutation('dr. Thandi Mokoena')).toBe('Dear Dr Mokoena');
    expect(salutation('Sports Clinic Boksburg')).toBe('Dear Sports Clinic Boksburg');
    expect(salutation(null)).toBe('Dear Colleague');
  });
  it('writes the outcome rows in words', () => {
    expect(scoreRow({ kind: 'pain', label: 'Pain', side: null, unit: '/10', first_value: 7, first_on: '2026-11-02', last_value: 2, last_on: '2026-11-30', count: 5 }))
      .toEqual(['Pain', '7/10 (2 Nov 2026)', '2/10 (30 Nov 2026)', 'Improved by 5']);
    expect(scoreRow({ kind: 'rom', label: 'Knee flexion', side: 'right', unit: '°', first_value: 90, first_on: '2026-11-02', last_value: 125, last_on: '2026-11-30', count: 4 })[3])
      .toBe('Improved by 35°');
    expect(scoreRow({ kind: 'function', label: 'LEFS', side: null, unit: '/80', first_value: 40, first_on: '2026-11-02', last_value: 40, last_on: '2026-11-02', count: 1 })[3])
      .toBe('Measured once');
  });
  it('summarises the sessions', () => {
    expect(sessionsLine({ sessions_done: 6, planned_sessions: 8, first_visit: '2026-11-02', last_visit: '2026-11-30' } as never)).toBe('6 sessions (of 8 planned), 2 Nov 2026 to 30 Nov 2026');
    expect(sessionsLine({ sessions_done: 1, planned_sessions: null, first_visit: '2026-11-02', last_visit: '2026-11-02' } as never)).toBe('1 session, on 2 Nov 2026');
  });
  it('names the file', () => {
    expect(letterFileName('discharge', 'Thabo', 'Molefe', '2026-11-30')).toBe('Discharge-report-Thabo-Molefe-2026-11-30.pdf');
  });
});
