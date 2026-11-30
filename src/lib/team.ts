// The team view of one patient: who's involved, each discipline's plans side by side, and open actions.
import { DISCIPLINES, disciplineLabel } from './disciplines';
import type { CaseAction, CaseConference, ClinicalNote, StaffMember, TreatmentPlan } from './types';

const ORDER = new Map(DISCIPLINES.map((d, i) => [d.value as string, i]));

export interface DisciplineGroup {
  discipline: string | null;
  label: string;
  plans: TreatmentPlan[];
}

/** Active plans grouped by discipline, in the usual order (physio, OT, speech, audiology…), unassigned last. */
export function plansByDiscipline(plans: TreatmentPlan[]): DisciplineGroup[] {
  const groups = new Map<string, DisciplineGroup>();
  for (const p of plans.filter((x) => x.status === 'active')) {
    const key = p.discipline ?? '';
    const g = groups.get(key) ?? { discipline: p.discipline ?? null, label: disciplineLabel(p.discipline) ?? 'Discipline not set', plans: [] };
    g.plans.push(p);
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => (ORDER.get(a.discipline ?? '') ?? 99) - (ORDER.get(b.discipline ?? '') ?? 99));
}

export interface TeamMember {
  name: string;
  discipline: string | null;
  role: string;   // what they've done for this patient, e.g. "2 notes · 1 plan"
}

/** Clinicians who've written notes or plans for this patient, with their discipline. */
export function involvedClinicians(notes: ClinicalNote[], plans: TreatmentPlan[], staff: StaffMember[]): TeamMember[] {
  const counts = new Map<string, { notes: number; plans: number; discipline: string | null }>();
  const bump = (name: string | null | undefined, kind: 'notes' | 'plans', discipline: string | null | undefined) => {
    if (!name) return;
    const c = counts.get(name) ?? { notes: 0, plans: 0, discipline: discipline ?? staff.find((s) => s.display_name === name)?.discipline ?? null };
    c[kind] += 1;
    counts.set(name, c);
  };
  for (const n of notes) if (n.signed_at) bump(n.author_name, 'notes', n.author_discipline);
  for (const p of plans) bump(p.author_name, 'plans', p.discipline);
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  return [...counts.entries()]
    .map(([name, c]) => ({ name, discipline: c.discipline, role: [c.notes ? plural(c.notes, 'note') : null, c.plans ? plural(c.plans, 'plan') : null].filter(Boolean).join(' · ') }))
    .sort((a, b) => (ORDER.get(a.discipline ?? '') ?? 99) - (ORDER.get(b.discipline ?? '') ?? 99) || a.name.localeCompare(b.name));
}

/** Open actions from finalised conferences, soonest due first (no date last). */
export function openActions(conferences: CaseConference[]): (CaseAction & { held_on: string })[] {
  return conferences
    .filter((c) => c.finalised_at)
    .flatMap((c) => c.actions.filter((a) => !a.done_at).map((a) => ({ ...a, held_on: c.held_on })))
    .sort((a, b) => (a.due_on ?? '9999').localeCompare(b.due_on ?? '9999') || a.held_on.localeCompare(b.held_on));
}

export const isOverdue = (a: Pick<CaseAction, 'due_on' | 'done_at'>, todayIso: string): boolean => !a.done_at && !!a.due_on && a.due_on < todayIso;
