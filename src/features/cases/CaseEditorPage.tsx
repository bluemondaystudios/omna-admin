import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useCases, usePatient, useSaveCase, useStaffList } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { todayISO } from '../../lib/dates';
import { attempt } from '../../lib/attempt';
import { useOnline } from '../../lib/useOnline';
import { DISCIPLINES, disciplineLabel, disciplinesOverlap } from '../../lib/disciplines';
import { ASSESSMENT_LABEL, CHECKLIST, checklistProgress } from '../../lib/cases';
import { patientName } from '../../lib/patientDisplay';
import type { AssessmentInvoice, CaseRow, ChecklistKey } from '../../lib/types';
import { PageHeader } from '../../ui/PageHeader';
import { Field } from '../../ui/Field';
import { ActionBar } from '../../ui/ActionBar';
import { Icd10Picker } from '../../ui/Icd10Picker';
import { FunderPicker } from '../funding/FundersPage';

type Form = {
  discipline: string; therapist_id: string; start_date: string; active: boolean; session_minutes: string; sessions_per_week: string;
  diagnosis: string; icd10_codes: string[];
  pmb: boolean; funder_id: string; reference: string; valid_from: string; valid_to: string;
  allocated: string; previous: string;
  steps: Record<ChecklistKey, string>;
  commission: boolean; assessment_invoice: AssessmentInvoice; action_note: string;
};

const emptySteps = () => Object.fromEntries(CHECKLIST.map((s) => [s.key, ''])) as Record<ChecklistKey, string>;
const str = (v: number | string | null | undefined) => (v == null ? '' : String(v));

function fromRow(c: CaseRow): Form {
  return {
    discipline: c.discipline, therapist_id: c.therapist_id ?? '', start_date: c.start_date, active: c.active,
    session_minutes: str(c.session_minutes), sessions_per_week: str(c.sessions_per_week), diagnosis: c.diagnosis ?? '', icd10_codes: c.icd10_codes,
    pmb: !!c.authorisation_id, funder_id: c.funder_id ?? '', reference: c.auth_reference ?? '', valid_from: c.auth_from ?? '', valid_to: c.auth_to ?? '',
    allocated: c.sessions_allocated ? String(c.sessions_allocated) : '', previous: String(c.sessions_previous ?? 0),
    steps: Object.fromEntries(CHECKLIST.map((s) => [s.key, c[s.key] ?? ''])) as Record<ChecklistKey, string>,
    commission: c.commission, assessment_invoice: c.assessment_invoice, action_note: c.action_note ?? '',
  };
}

const whole = (v: string) => (v.trim() === '' ? null : Number(v));

/** Check what the database would refuse, in plain words. */
function problems(f: Form): string | null {
  if (!f.discipline) return 'Choose the discipline.';
  if (f.session_minutes && !(Number(f.session_minutes) >= 5 && Number(f.session_minutes) <= 480)) return 'Session length is in minutes, between 5 and 480.';
  if (f.sessions_per_week && !(Number(f.sessions_per_week) > 0 && Number(f.sessions_per_week) <= 14)) return 'Sessions per week: a number up to 14.';
  if (f.allocated && !(Number.isInteger(Number(f.allocated)) && Number(f.allocated) >= 0 && Number(f.allocated) <= 500)) return 'Total allocated: a whole number up to 500.';
  if (!(Number.isInteger(Number(f.previous || 0)) && Number(f.previous || 0) >= 0)) return 'Previous completed: a whole number.';
  if (f.pmb) {
    if (!f.funder_id) return 'Choose the medical aid or funder for the authorisation.';
    if (!f.valid_from || !f.valid_to) return 'Enter the authorisation’s From and To dates.';
    if (f.valid_to < f.valid_from) return 'The authorisation’s To date is before its From date.';
    if (!f.allocated || Number(f.allocated) < 1) return 'Enter the sessions authorised (Total allocated).';
  }
  return null;
}

/** A patient in one discipline: Raju's sheet row as a form. */
export function CaseEditorPage() {
  const { id: patientId, caseId } = useParams();
  const navigate = useNavigate();
  const online = useOnline();
  const patient = usePatient(patientId);
  const cases = useCases(patientId ?? null);
  const staff = useStaffList();
  const save = useSaveCase();
  const existing = caseId ? cases.data?.find((c) => c.id === caseId) : undefined;
  const [f, setF] = useState<Form | null>(caseId ? null : {
    discipline: '', therapist_id: '', start_date: todayISO(), active: true, session_minutes: '', sessions_per_week: '', diagnosis: '', icd10_codes: [],
    pmb: false, funder_id: '', reference: '', valid_from: todayISO(), valid_to: '', allocated: '', previous: '0',
    steps: emptySteps(), commission: false, assessment_invoice: 'pending', action_note: '',
  });
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (existing && !f) setF(fromRow(existing)); }, [existing, f]);

  if (patient.isError || cases.isError) return <p className="alert alert-error">{friendlyError(patient.error ?? cases.error)}</p>;
  if (!patient.data || !f || (caseId && !existing)) return <div className="page" aria-busy="true" />;
  const p = patient.data;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => (x ? { ...x, [k]: v } : x));
  const setStep = (k: ChecklistKey, v: string) => setF((x) => (x ? { ...x, steps: { ...x.steps, [k]: v } } : x));
  const clinicians = (staff.data ?? []).filter((s) => s.role === 'clinician' && (s.active || s.user_id === f.therapist_id));
  const suited = clinicians.filter((s) => !f.discipline || disciplinesOverlap(s.discipline, f.discipline));
  const others = clinicians.filter((s) => !suited.includes(s));
  const progress = checklistProgress(f.steps);

  async function submit() {
    const why = problems(f!);
    setError(why);
    if (why) return;
    const values = {
      discipline: f!.discipline, therapist_id: f!.therapist_id || null, start_date: f!.start_date || todayISO(), active: f!.active,
      session_minutes: whole(f!.session_minutes), sessions_per_week: whole(f!.sessions_per_week), diagnosis: f!.diagnosis.trim() || null, icd10_codes: f!.icd10_codes,
      sessions_allocated: f!.pmb ? null : whole(f!.allocated), sessions_previous: f!.pmb ? 0 : Number(f!.previous || 0),
      ...Object.fromEntries(CHECKLIST.map((s) => [s.key, f!.steps[s.key] || null])),
      commission: f!.commission, assessment_invoice: f!.assessment_invoice, action_note: f!.action_note.trim() || null,
    };
    const auth = f!.pmb ? { funder_id: f!.funder_id, reference: f!.reference.trim() || null, valid_from: f!.valid_from, valid_to: f!.valid_to, sessions_authorised: Number(f!.allocated), sessions_used_before: Number(f!.previous || 0) } : null;
    if (await attempt(() => save.mutateAsync({ id: caseId, patientId: p.id, values, auth }))) navigate(`/patients/${p.id}`, { replace: true });
  }

  return (
    <div className="page">
      <PageHeader title={caseId ? `${disciplineLabel(f.discipline) ?? 'Case'}` : 'New case'} back={`/patients/${p.id}`} sub={[patientName(p), p.file_no].filter(Boolean).join(' · ')} />
      <form className="form has-action-bar" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <fieldset className="fieldset card">
          <legend>Therapy</legend>
          <div className="row-2">
            <Field id="c-disc" label="Discipline">
              <select id="c-disc" className="input" value={f.discipline} onChange={(e) => set('discipline', e.target.value)}>
                <option value="">Choose…</option>
                {DISCIPLINES.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
            </Field>
            <Field id="c-ther" label="Therapist" optional>
              <select id="c-ther" className="input" value={f.therapist_id} onChange={(e) => set('therapist_id', e.target.value)}>
                <option value="">Not assigned</option>
                {suited.map((s) => <option key={s.user_id} value={s.user_id}>{s.display_name}</option>)}
                {others.length ? <optgroup label="Other disciplines">{others.map((s) => <option key={s.user_id} value={s.user_id}>{s.display_name}</option>)}</optgroup> : null}
              </select>
            </Field>
          </div>
          <div className="row-2">
            <Field id="c-start" label="Start date"><input id="c-start" className="input" type="date" value={f.start_date} onChange={(e) => set('start_date', e.target.value)} /></Field>
            <label className="check case-active"><input type="checkbox" checked={f.active} onChange={(e) => set('active', e.target.checked)} /> Active</label>
          </div>
          <div className="row-2">
            <Field id="c-min" label="Session length (min)" optional><input id="c-min" className="input" inputMode="numeric" value={f.session_minutes} onChange={(e) => set('session_minutes', e.target.value)} /></Field>
            <Field id="c-week" label="Sessions per week" optional><input id="c-week" className="input" inputMode="decimal" value={f.sessions_per_week} onChange={(e) => set('sessions_per_week', e.target.value)} /></Field>
          </div>
        </fieldset>

        <fieldset className="fieldset card">
          <legend>Diagnosis and authorisation</legend>
          <Field id="c-diag" label="Diagnosis" optional><input id="c-diag" className="input" maxLength={200} value={f.diagnosis} onChange={(e) => set('diagnosis', e.target.value)} /></Field>
          <Field id="c-icd" label="ICD-10 code" optional><Icd10Picker id="c-icd" value={f.icd10_codes} onChange={(codes) => set('icd10_codes', codes)} /></Field>
          <label className="check"><input type="checkbox" checked={f.pmb} onChange={(e) => set('pmb', e.target.checked)} /> PMB / medical aid authorisation</label>
          {f.pmb ? (
            <>
              <Field id="c-funder" label="Medical aid or funder"><FunderPicker id="c-funder" value={f.funder_id} onChange={(v) => set('funder_id', v)} /></Field>
              <Field id="c-ref" label="PMB auth no." optional><input id="c-ref" className="input" autoComplete="off" value={f.reference} onChange={(e) => set('reference', e.target.value)} /></Field>
              <div className="row-2">
                <Field id="c-from" label="From"><input id="c-from" className="input" type="date" value={f.valid_from} onChange={(e) => set('valid_from', e.target.value)} /></Field>
                <Field id="c-to" label="To"><input id="c-to" className="input" type="date" value={f.valid_to} onChange={(e) => set('valid_to', e.target.value)} /></Field>
              </div>
            </>
          ) : <p className="muted small">Cash and EFT patients: leave this off, and record the sessions allocated below.</p>}
        </fieldset>

        <fieldset className="fieldset card">
          <legend>Sessions</legend>
          <div className="row-2">
            <Field id="c-alloc" label={f.pmb ? 'Total allocated (authorised)' : 'Total allocated'} optional={!f.pmb}><input id="c-alloc" className="input" inputMode="numeric" value={f.allocated} onChange={(e) => set('allocated', e.target.value)} /></Field>
            <Field id="c-prev" label="Previous completed" hint="Done before this system"><input id="c-prev" className="input" inputMode="numeric" value={f.previous} onChange={(e) => set('previous', e.target.value)} /></Field>
          </div>
          <p className="muted small">Current completed, total completed and the balance are worked out from the visits recorded here.
            {existing ? ` Now: ${existing.sessions_current} recorded here, ${existing.sessions_total} in total${existing.sessions_allocated ? `, ${existing.sessions_balance} left` : ''}.` : ''}</p>
        </fieldset>

        <fieldset className="fieldset card">
          <legend>Status ({progress.pct}% complete)</legend>
          <div className="progress-bar" role="img" aria-label={`${progress.done} of ${CHECKLIST.length} steps done`}><span style={{ width: `${progress.pct}%` }} /></div>
          <ul className="checklist">
            {CHECKLIST.map((s) => (
              <li key={s.key} className={f.steps[s.key] ? 'is-done' : ''}>
                <label htmlFor={`c-${s.key}`}>{s.label}</label>
                <input id={`c-${s.key}`} className="input" type="date" value={f.steps[s.key]} onChange={(e) => setStep(s.key, e.target.value)} />
                {!f.steps[s.key] ? <button type="button" className="btn btn-link btn-sm" onClick={() => setStep(s.key, todayISO())}>Today</button>
                  : <button type="button" className="btn btn-link btn-sm" aria-label={`Clear ${s.label}`} onClick={() => setStep(s.key, '')}>Clear</button>}
              </li>
            ))}
          </ul>
        </fieldset>

        <fieldset className="fieldset card">
          <legend>Admin</legend>
          <label className="check"><input type="checkbox" checked={f.commission} onChange={(e) => set('commission', e.target.checked)} /> Commission</label>
          <Field id="c-inv" label="Assessment invoice">
            <select id="c-inv" className="input" value={f.assessment_invoice} onChange={(e) => set('assessment_invoice', e.target.value as AssessmentInvoice)}>
              {(Object.keys(ASSESSMENT_LABEL) as AssessmentInvoice[]).map((k) => <option key={k} value={k}>{ASSESSMENT_LABEL[k]}</option>)}
            </select>
          </Field>
          <Field id="c-note" label="Notes / actions" optional hint={`${f.action_note.length}/40`}>
            <input id="c-note" className="input" maxLength={40} value={f.action_note} onChange={(e) => set('action_note', e.target.value)} />
          </Field>
        </fieldset>

        {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
        {save.isError ? <p className="alert alert-error" role="alert">{friendlyError(save.error)}</p> : null}
        <ActionBar>
          <button type="submit" className="btn btn-primary grow" disabled={!online || save.isPending}>{save.isPending ? 'Saving…' : caseId ? 'Save case' : 'Add case'}</button>
        </ActionBar>
      </form>
    </div>
  );
}
