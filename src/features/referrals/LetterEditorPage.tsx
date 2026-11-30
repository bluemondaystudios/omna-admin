import { useState } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { useClinicalRecord, useCreateLetter, usePatient } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { todayISO } from '../../lib/dates';
import { attempt } from '../../lib/attempt';
import { canSeeClinical } from '../../lib/roles';
import { patientName } from '../../lib/patientDisplay';
import { useOnline } from '../../lib/useOnline';
import { buildSeries, seriesChange } from '../../lib/progress';
import { LETTER_KIND_LABELS, LETTER_SECTIONS } from '../../lib/letters';
import type { LetterKind, LetterTextKey, OutcomeMeasure, TreatmentPlan } from '../../lib/types';
import { useStaff } from '../auth/StaffContext';
import { PageHeader } from '../../ui/PageHeader';
import { Field } from '../../ui/Field';
import { ActionBar } from '../../ui/ActionBar';
import { ReferrerPicker } from './ReferrersPage';

function Editor({ patientId, plans, measures, initialPlan }: { patientId: string; plans: TreatmentPlan[]; measures: OutcomeMeasure[]; initialPlan?: TreatmentPlan }) {
  const navigate = useNavigate();
  const online = useOnline();
  const create = useCreateLetter();
  const [planId, setPlanId] = useState(initialPlan?.id ?? '');
  const plan = plans.find((p) => p.id === planId);
  const [kind, setKind] = useState<LetterKind>(initialPlan && initialPlan.status !== 'active' ? 'discharge' : 'progress');
  const [referrer, setReferrer] = useState(initialPlan?.referrer_id ?? '');
  const [date, setDate] = useState(todayISO());
  const [includeScores, setIncludeScores] = useState(true);
  const [text, setText] = useState<Partial<Record<LetterTextKey, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const back = `/patients/${patientId}/clinical`;
  const series = plan ? buildSeries(measures, plan.id) : [];

  return (
    <form className="form has-action-bar" noValidate onSubmit={async (e) => {
      e.preventDefault();
      const hasText = Object.values(text).some((t) => t && t.trim());
      if (!hasText && !planId) return setError('Write something in the letter, or link it to a treatment plan.');
      if (!window.confirm('Create this letter? Letters can’t be changed afterwards; to correct one, write a new letter.')) return;
      setError(null);
      if (await attempt(() => create.mutateAsync({ patientId, planId: planId || null, kind, referrerId: referrer || null, letterDate: date, text, includeScores }))) navigate(`${back}#letters`);
    }}>
      <fieldset className="fieldset card">
        <legend>Letter</legend>
        <div className="segmented segmented-2" role="radiogroup" aria-label="Kind of letter">
          {(['progress', 'discharge'] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={`seg${kind === k ? ' is-active' : ''}`} onClick={() => setKind(k)}>{LETTER_KIND_LABELS[k]}</button>
          ))}
        </div>
        <Field id="lt-to" label="To" optional hint="Without one, the letter starts “Dear Colleague”">
          <ReferrerPicker id="lt-to" value={referrer} onChange={setReferrer} />
        </Field>
        <div className="row-2">
          <Field id="lt-plan" label="Treatment plan" optional>
            <select id="lt-plan" className="input" value={planId} onChange={(e) => { setPlanId(e.target.value); const p = plans.find((x) => x.id === e.target.value); if (p?.referrer_id && !referrer) setReferrer(p.referrer_id); }}>
              <option value="">None</option>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.condition}</option>)}
            </select>
          </Field>
          <Field id="lt-date" label="Date">
            <input id="lt-date" className="input" type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        {plan ? (
          <p className="muted small">From the plan: the condition{plan.icd10_codes.length ? ' and ICD-10 codes' : ''}, sessions ({plan.sessions_done}{plan.planned_sessions ? ` of ${plan.planned_sessions}` : ''}){kind === 'progress' && plan.goals ? ', the goals' : ''}{kind === 'discharge' && plan.outcome_summary ? ', the outcome you wrote when ending it' : ''}.</p>
        ) : null}
      </fieldset>

      {plan && series.length ? (
        <fieldset className="fieldset card">
          <legend>Outcome measures</legend>
          <label className="check"><input type="checkbox" checked={includeScores} onChange={(e) => setIncludeScores(e.target.checked)} /> Include a table of first and latest scores</label>
          {includeScores ? (
            <ul className="plain-list small">
              {series.map((s) => <li key={s.key}><strong>{s.title}</strong>: {seriesChange(s)?.text ?? 'measured once'}</li>)}
            </ul>
          ) : null}
        </fieldset>
      ) : null}

      <fieldset className="fieldset card">
        <legend>Your words</legend>
        {LETTER_SECTIONS.map((sec) => (
          <Field key={sec.key} id={`lt-${sec.key}`} label={sec.label} optional hint={sec.hint}>
            <textarea id={`lt-${sec.key}`} className="input" rows={sec.key === 'findings' ? 3 : 4} value={text[sec.key] ?? ''} onChange={(e) => setText((t) => ({ ...t, [sec.key]: e.target.value }))} />
          </Field>
        ))}
      </fieldset>

      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
      {create.isError ? <p className="alert alert-error" role="alert">Couldn't create the letter. {friendlyError(create.error)}</p> : null}
      <ActionBar>
        <button type="button" className="btn btn-secondary" onClick={() => navigate(back)}>Cancel</button>
        <button type="submit" className="btn btn-primary grow" disabled={!online || create.isPending}>{create.isPending ? 'Creating…' : 'Create letter'}</button>
      </ActionBar>
    </form>
  );
}

export function LetterEditorPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const staff = useStaff();
  const allowed = canSeeClinical(staff);
  const patient = usePatient(id);
  const record = useClinicalRecord(id, allowed);
  if (!allowed) return <Navigate to={`/patients/${id}`} replace />;
  if (patient.isError || record.isError) return <p className="alert alert-error">{friendlyError(patient.error ?? record.error)}</p>;
  if (!patient.data || !record.data) return <div className="page" aria-busy="true" />;
  const plans = record.data.plans ?? [];
  const initialPlan = plans.find((p) => p.id === params.get('plan')) ?? plans.find((p) => p.status === 'active');
  return (
    <div className="page">
      <PageHeader title="New report letter" back={`/patients/${id}/clinical`} sub={patientName(patient.data)} />
      <Editor patientId={patient.data.id} plans={plans} measures={record.data.measures ?? []} initialPlan={initialPlan} />
    </div>
  );
}
