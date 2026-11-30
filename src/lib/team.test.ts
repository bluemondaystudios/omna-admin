import { describe, expect, it } from 'vitest';
import { involvedClinicians, isOverdue, openActions, plansByDiscipline } from './team';
import type { CaseConference, ClinicalNote, TreatmentPlan } from './types';

const plan = (p: Partial<TreatmentPlan>): TreatmentPlan => ({
  id: Math.random().toString(), patient_id: 'p', condition: 'x', icd10_codes: [], goals: null, planned_sessions: null, started_on: '2026-11-01',
  status: 'active', ended_on: null, outcome_summary: null, referrer_id: null, created_at: '', updated_at: '', sessions_done: 0, ...p,
});

describe('team view', () => {
  it('groups active plans by discipline in the usual order', () => {
    const g = plansByDiscipline([
      plan({ discipline: 'speech_therapy', condition: 'Dysphagia' }),
      plan({ discipline: null, condition: 'Unknown' }),
      plan({ discipline: 'physiotherapy', condition: 'Stroke rehab' }),
      plan({ discipline: 'physiotherapy', condition: 'Old', status: 'completed' }),
    ]);
    expect(g.map((x) => x.label)).toEqual(['Physiotherapy', 'Speech therapy', 'Discipline not set']);
    expect(g[0]!.plans.map((p) => p.condition)).toEqual(['Stroke rehab']);
  });
  it('lists who is involved and what they did', () => {
    const note = (author_name: string, author_discipline: string, signed = true) => ({ author_name, author_discipline, signed_at: signed ? 'x' : null }) as ClinicalNote;
    const team = involvedClinicians(
      [note('Faatimah Essop', 'speech_audiology'), note('Faatimah Essop', 'speech_audiology'), note('Thabo', 'physiotherapy', false)],
      [plan({ author_name: 'Dr A.H. Narotam', discipline: 'physiotherapy' })], []);
    expect(team).toEqual([
      { name: 'Dr A.H. Narotam', discipline: 'physiotherapy', role: '1 plan' },
      { name: 'Faatimah Essop', discipline: 'speech_audiology', role: '2 notes' },
    ]);
  });
  it('lists open actions from finalised conferences, soonest first', () => {
    const conf = (finalised: boolean, actions: Partial<CaseConference['actions'][number]>[]) => ({ held_on: '2026-11-20', finalised_at: finalised ? 'x' : null, actions }) as CaseConference;
    const open = openActions([
      conf(true, [{ description: 'later', due_on: null, done_at: null }, { description: 'soon', due_on: '2026-12-01', done_at: null }, { description: 'done', due_on: null, done_at: 'x' }]),
      conf(false, [{ description: 'draft', due_on: '2026-11-01', done_at: null }]),
    ]);
    expect(open.map((a) => a.description)).toEqual(['soon', 'later']);
    expect(isOverdue({ due_on: '2026-11-29', done_at: null }, '2026-11-30')).toBe(true);
    expect(isOverdue({ due_on: '2026-11-29', done_at: 'x' }, '2026-11-30')).toBe(false);
  });
});
