import { describe, expect, it } from 'vitest';
import { buildSeries, formatScore, scoresFromForm, seriesChange, sessionsFraction, sessionsText, yDomain } from './progress';
import type { OutcomeMeasure } from './types';

let n = 0;
const m = (p: Partial<OutcomeMeasure>): OutcomeMeasure => ({
  id: `m${++n}`, patient_id: 'p', plan_id: 'plan1', measured_on: '2026-11-01', kind: 'pain', label: 'Pain', side: null,
  value: 5, scale_max: 10, unit: '/10', notes: null, recorded_by: 'u', created_at: `2026-11-01T08:00:0${n % 10}Z`, ...p,
});

describe('buildSeries', () => {
  const data = [
    m({ measured_on: '2026-11-08', value: 3 }),
    m({ measured_on: '2026-11-01', value: 7 }),
    m({ kind: 'rom', label: 'Knee flexion', side: 'right', value: 90, unit: '°', scale_max: null, measured_on: '2026-11-01' }),
    m({ kind: 'rom', label: 'knee flexion', side: 'right', value: 120, unit: '°', scale_max: null, measured_on: '2026-11-08' }),
    m({ kind: 'rom', label: 'Knee flexion', side: 'left', value: 135, unit: '°', scale_max: null }),
    m({ kind: 'function', label: 'LEFS', value: 40, scale_max: 80, unit: '/80', plan_id: 'plan2' }),
  ];

  it('groups by measure and side, pain first, then function, then range of motion', () => {
    expect(buildSeries(data).map((s) => s.title)).toEqual(['Pain', 'LEFS', 'Knee flexion (L)', 'Knee flexion (R)']);
  });
  it('orders points oldest first and ignores the case of the label', () => {
    const s = buildSeries(data);
    expect(s[0]!.points.map((p) => p.value)).toEqual([7, 3]);
    expect(s[3]!.points.map((p) => p.value)).toEqual([90, 120]);
  });
  it('can show one plan only', () => {
    expect(buildSeries(data, 'plan2').map((s) => s.title)).toEqual(['LEFS']);
  });
});

describe('seriesChange', () => {
  it('pain going down is an improvement', () => {
    const [pain] = buildSeries([m({ value: 7, measured_on: '2026-11-01' }), m({ value: 3, measured_on: '2026-11-08' })]);
    expect(seriesChange(pain!)).toMatchObject({ delta: -4, verdict: 'improved', text: '7/10 → 3/10, improved by 4' });
  });
  it('range of motion going up is an improvement, in degrees', () => {
    const [rom] = buildSeries([
      m({ kind: 'rom', label: 'Knee flexion', value: 90, unit: '°', scale_max: null, measured_on: '2026-11-01' }),
      m({ kind: 'rom', label: 'Knee flexion', value: 85, unit: '°', scale_max: null, measured_on: '2026-11-08' }),
    ]);
    expect(seriesChange(rom!)).toMatchObject({ verdict: 'worse', text: '90° → 85°, worse by 5°' });
  });
  it('knows which way each functional scale improves', () => {
    const [odi] = buildSeries([m({ kind: 'function', label: 'ODI', value: 40, scale_max: 100, unit: '%' }), m({ kind: 'function', label: 'ODI', value: 22, scale_max: 100, unit: '%', measured_on: '2026-11-09' })]);
    expect(seriesChange(odi!)?.text).toBe('40% → 22%, improved by 18%');
    const [lefs] = buildSeries([m({ kind: 'function', label: 'LEFS', value: 40, scale_max: 80, unit: '/80' }), m({ kind: 'function', label: 'LEFS', value: 52, scale_max: 80, unit: '/80', measured_on: '2026-11-09' })]);
    expect(seriesChange(lefs!)?.verdict).toBe('improved');
  });
  it('needs two scores', () => {
    expect(seriesChange(buildSeries([m({})])[0]!)).toBeNull();
  });
});

describe('yDomain', () => {
  it('uses the scale where there is one', () => {
    expect(yDomain({ kind: 'pain', scaleMax: 10, points: [{ date: '', value: 3, id: '' }] })).toEqual({ min: 0, max: 10, ticks: [0, 2, 4, 6, 8, 10] });
    expect(yDomain({ kind: 'function', scaleMax: 80, points: [] }).ticks).toEqual([0, 20, 40, 60, 80]);
  });
  it('rounds up to a nice number otherwise, and allows negative degrees', () => {
    expect(yDomain({ kind: 'rom', scaleMax: null, points: [{ date: '', value: 118, id: '' }] })).toMatchObject({ min: 0, max: 150 });
    expect(yDomain({ kind: 'rom', scaleMax: null, points: [{ date: '', value: -10, id: '' }, { date: '', value: 5, id: '' }] }).min).toBeLessThan(0);
  });
});

describe('formatting', () => {
  it('formats scores with their unit', () => {
    expect(formatScore(7, '/10')).toBe('7/10');
    expect(formatScore(92.5, '°')).toBe('92,5°');
    expect(formatScore(12.4, 's')).toBe('12,4 s');
  });
  it('describes sessions', () => {
    expect(sessionsText({ sessions_done: 4, planned_sessions: 6 })).toBe('Session 4 of 6');
    expect(sessionsText({ sessions_done: 1, planned_sessions: null })).toBe('1 session');
    expect(sessionsFraction({ sessions_done: 8, planned_sessions: 6 })).toBe(1);
    expect(sessionsFraction({ sessions_done: 2, planned_sessions: null })).toBeNull();
  });
});

describe('scoresFromForm', () => {
  it('collects pain, movements and functional scores, skipping empty rows', () => {
    const r = scoresFromForm(4, [{ movement: 'Knee flexion', side: 'right', degrees: '92,5' }, { movement: '', side: '', degrees: '' }], [{ scale: 'LEFS', value: '41' }, { scale: 'ODI', value: '' }]);
    expect(r.error).toBeNull();
    expect(r.measures).toEqual([
      { kind: 'pain', label: 'Pain', side: null, value: 4, scale_max: 10, unit: '/10' },
      { kind: 'rom', label: 'Knee flexion', side: 'right', value: 92.5, scale_max: null, unit: '°' },
      { kind: 'function', label: 'LEFS', side: null, value: 41, scale_max: 80, unit: '/80' },
    ]);
  });
  it('says what to fix', () => {
    expect(scoresFromForm(null, [], []).error).toBe('Enter at least one score.');
    expect(scoresFromForm(null, [{ movement: '', side: '', degrees: '90' }], []).error).toMatch(/which movement/);
    expect(scoresFromForm(null, [{ movement: 'Hip flexion', side: '', degrees: 'abc' }], []).error).toMatch(/Hip flexion/);
    expect(scoresFromForm(null, [], [{ scale: 'LEFS', value: '95' }]).error).toBe('LEFS: enter a number from 0 to 80.');
    expect(scoresFromForm(null, [], [{ scale: 'TUG', value: '-1' }]).error).toBe('TUG: enter a number of 0 or more.');
  });
});

describe('scoresFromForm with last session\'s movements', () => {
  it('skips a prefilled movement with no degrees', () => {
    expect(scoresFromForm(2, [{ movement: 'Knee flexion', side: 'right', degrees: '' }], []).measures).toHaveLength(1);
  });
});
