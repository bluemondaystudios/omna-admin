import { useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { useAuthorisations, useClinicalRecord, useCreateFunderReport, useFunders, usePatient } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { addDays, todayISO } from '../../lib/dates';
import { attempt } from '../../lib/attempt';
import { canSeeClinical } from '../../lib/roles';
import { DISCIPLINES, disciplineLabel, disciplinesOverlap } from '../../lib/disciplines';
import { authTitle, usageText } from '../../lib/funding';
import { patientName } from '../../lib/patientDisplay';
import { useOnline } from '../../lib/useOnline';
import type { AuthorisationUsage, TreatmentPlan } from '../../lib/types';
import { useStaff } from '../auth/StaffContext';
import { PageHeader } from '../../ui/PageHeader';
import { Field } from '../../ui/Field';
import { ActionBar } from '../../ui/ActionBar';
import { FunderPicker } from './FundersPage';

const ORDER = new Map(DISCIPLINES.map((d, i) => [d.value as string, i]));

function Editor({ patientId, plans, auths }: { patientId: string; plans: TreatmentPlan[]; auths: AuthorisationUsage[] }) {
  const navigate = useNavigate();
  const online = useOnline();
  const create = useCreateFunderReport();
  const live = auths.filter((a) => a.status !== 'cancelled');
  const [funderId, setFunderId] = useState(live[0]?.funder_id ?? '');
  const forFunder = live.filter((a) => a.funder_id === funderId);
  const earliest = forFunder.filter((a) => a.status !== 'expired').map((a) => a.valid_from).sort()[0];
  const [from, setFrom] = useState(earliest && earliest < todayISO() ? earliest : addDays(todayISO(), -30));
  const [to, setTo] = useState(todayISO());
  // One section per discipline with a plan; an authorisation adds one only if no plan's discipline already covers it
  const disciplines = useMemo(() => {
    const fromPlans = [...new Set(plans.filter((p) => p.status === 'active' || (p.ended_on ?? '') >= from).map((p) => p.discipline ?? 'other'))];
    const fromAuths = forFunder.map((a) => a.discipline).filter((d) => !fromPlans.some((p) => disciplinesOverlap(d, p)));
    return [...new Set([...fromPlans, ...fromAuths])].sort((a, b) => (ORDER.get(a) ?? 99) - (ORDER.get(b) ?? 99));
  }, [plans, forFunder, from]);
  const [summary, setSummary] = useState('');
  const [recommendations, setRecommendations] = useState('');
  const [words, setWords] = useState<Record<string, { progress: string; request: string }>>({});
  const [error, setError] = useState<string | null>(null);
  const setWord = (d: string, patch: Partial<{ progress: string; request: string }>) => setWords((w) => ({ ...w, [d]: { progress: '', request: '', ...w[d], ...patch } }));
  const back = `/patients/${patientId}/team`;

  return (
    <form className="form has-action-bar" noValidate onSubmit={async (e) => {
      e.preventDefault();
      if (!funderId) return setError('Choose who the report is for.');
      if (!from || !to || to < from) return setError('The period must end on or after it starts.');
      if (to > todayISO()) return setError('The period can’t end in the future.');
      if (!window.confirm('Create this funder report? Reports can’t be changed afterwards; to correct one, write a new report.')) return;
      setError(null);
      const text = {
        summary, recommendations,
        disciplines: Object.fromEntries(Object.entries(words).map(([d, w]) => [d, { progress: w.progress, request_sessions: w.request ? Number(w.request) : null }])),
      };
      if (await attempt(() => create.mutateAsync({ patientId, funderId, periodFrom: from, periodTo: to, text }))) navigate(`${back}#funder-reports`);
    }}>
      <fieldset className="fieldset card">
        <legend>Report</legend>
        <Field id="fr-funder" label="For"><FunderPicker id="fr-funder" value={funderId} onChange={setFunderId} /></Field>
        <div className="row-2">
          <Field id="fr-from" label="Period from"><input id="fr-from" className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field id="fr-to" label="to"><input id="fr-to" className="input" type="date" value={to} max={todayISO()} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        {forFunder.length ? (
          <ul className="plain-list small">{forFunder.map((a) => <li key={a.id}><strong>{authTitle(a)}</strong>: {usageText(a)}</li>)}</ul>
        ) : funderId ? <p className="muted small">No authorisations from this funder are recorded for the patient. The report can still be written.</p> : null}
        <Field id="fr-summary" label="Summary" optional hint="The patient's overall progress at home, in a few sentences">
          <textarea id="fr-summary" className="input" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} />
        </Field>
      </fieldset>

      {disciplines.map((d) => (
        <fieldset key={d} className="fieldset card">
          <legend className="discipline-legend">{disciplineLabel(d) ?? 'Other'}</legend>
          <p className="muted small">The plan, goals, sessions and first and latest scores are filled in from the record.</p>
          <Field id={`fr-${d}-progress`} label="Progress" optional>
            <textarea id={`fr-${d}-progress`} className="input" rows={3} value={words[d]?.progress ?? ''} onChange={(e) => setWord(d, { progress: e.target.value })} />
          </Field>
          <Field id={`fr-${d}-req`} label="Further sessions requested" optional>
            <input id={`fr-${d}-req`} className="input" inputMode="numeric" value={words[d]?.request ?? ''} onChange={(e) => setWord(d, { request: e.target.value.replace(/\D/g, '') })} />
          </Field>
        </fieldset>
      ))}

      <fieldset className="fieldset card">
        <legend>Recommendations</legend>
        <Field id="fr-recs" label="Recommendations" optional hint="E.g. “Continue all three disciplines for four weeks, then review discharge”">
          <textarea id="fr-recs" className="input" rows={3} value={recommendations} onChange={(e) => setRecommendations(e.target.value)} />
        </Field>
      </fieldset>

      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
      {create.isError ? <p className="alert alert-error" role="alert">Couldn't create the report. {friendlyError(create.error)}</p> : null}
      <ActionBar>
        <button type="button" className="btn btn-secondary" onClick={() => navigate(back)}>Cancel</button>
        <button type="submit" className="btn btn-primary grow" disabled={!online || create.isPending}>{create.isPending ? 'Creating…' : 'Create report'}</button>
      </ActionBar>
    </form>
  );
}

export function FunderReportEditorPage() {
  const { id } = useParams();
  const staff = useStaff();
  const allowed = canSeeClinical(staff);
  const patient = usePatient(id);
  const record = useClinicalRecord(id, allowed);
  const auths = useAuthorisations(id ?? null, !!id);
  useFunders();
  if (!allowed) return <Navigate to={`/patients/${id}`} replace />;
  if (patient.isError || record.isError || auths.isError) return <p className="alert alert-error">{friendlyError(patient.error ?? record.error ?? auths.error)}</p>;
  if (!patient.data || !record.data || !auths.data) return <div className="page" aria-busy="true" />;
  return (
    <div className="page">
      <PageHeader title="New funder report" back={`/patients/${id}/team`} sub={patientName(patient.data)} />
      <Editor patientId={patient.data.id} plans={record.data.plans ?? []} auths={auths.data} />
    </div>
  );
}
