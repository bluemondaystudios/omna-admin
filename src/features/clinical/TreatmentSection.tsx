import { Link } from 'react-router';
import { useMemo, useState } from 'react';
import { useAddMeasures, useDeleteMeasure, useSavePlan, useSetPlanStatus } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDate, todayISO } from '../../lib/dates';
import { attempt } from '../../lib/attempt';
import { codeLabel } from '../../lib/icd10';
import { useOnline } from '../../lib/useOnline';
import {
  buildSeries, FUNCTION_SCALES, formatScore, PLAN_STATUS_LABELS, ROM_MOVEMENTS, scoresFromForm, seriesTitle, sessionsFraction, sessionsText,
  type FnRow, type RomRow,
} from '../../lib/progress';
import type { OutcomeMeasure, PlanStatus, TreatmentPlan } from '../../lib/types';
import { Sheet } from '../../ui/Sheet';
import { Field } from '../../ui/Field';
import { Icon } from '../../ui/Icon';
import { EmptyState } from '../../ui/EmptyState';
import { Icd10Picker } from '../../ui/Icd10Picker';
import { ProgressChart } from './ProgressChart';
import { ReferrerPicker, referrerLabel } from '../referrals/ReferrersPage';
import { useReferrers, useStaffList } from '../../lib/api';
import { DISCIPLINES, disciplineLabel } from '../../lib/disciplines';

// ---------------------------------------------------------------------------
// Plan form: new or edit
// ---------------------------------------------------------------------------

function PlanForm({ patientId, plan, defaultReferrer, onDone }: { patientId: string; plan?: TreatmentPlan; defaultReferrer: string | null; onDone: () => void }) {
  const online = useOnline();
  const save = useSavePlan();
  const [condition, setCondition] = useState(plan?.condition ?? '');
  const [codes, setCodes] = useState<string[]>(plan?.icd10_codes ?? []);
  const [goals, setGoals] = useState(plan?.goals ?? '');
  const [planned, setPlanned] = useState(plan?.planned_sessions ? String(plan.planned_sessions) : '');
  const [started, setStarted] = useState(plan?.started_on ?? todayISO());
  const [referrer, setReferrer] = useState(plan ? plan.referrer_id ?? '' : defaultReferrer ?? '');
  const staff = useStaffList();
  const myDiscipline = staff.data?.find((x) => x.is_me)?.discipline ?? '';
  const [discipline, setDiscipline] = useState<string | null>(plan ? plan.discipline ?? '' : null);   // null: not chosen yet, use mine
  const disc = discipline ?? myDiscipline;
  const [error, setError] = useState<string | null>(null);

  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      const n = planned.trim() === '' ? null : Number(planned);
      if (!condition.trim()) return setError('Say what condition is being treated.');
      if (n !== null && (!Number.isInteger(n) || n < 1 || n > 200)) return setError('Planned sessions should be a whole number from 1 to 200, or left empty.');
      setError(null);
      if (await attempt(() => save.mutateAsync({ id: plan?.id ?? null, patientId, condition, icd10: codes, goals, plannedSessions: n, startedOn: started, referrerId: referrer || null, discipline: disc || null }))) onDone();
    }}>
      <Field id="tp-condition" label="Condition" hint="E.g. “Right ACL reconstruction, week 2” or “Mechanical low back pain”">
        <input id="tp-condition" className="input" autoComplete="off" value={condition} onChange={(e) => setCondition(e.target.value)} />
      </Field>
      <Field id="tp-icd" label="ICD-10 codes" optional>
        <Icd10Picker id="tp-icd" value={codes} onChange={setCodes} />
      </Field>
      <Field id="tp-goals" label="Goals" optional hint="What the patient wants to get back to. One per line.">
        <textarea id="tp-goals" className="input" rows={3} value={goals} onChange={(e) => setGoals(e.target.value)} />
      </Field>
      <div className="row-2">
        <Field id="tp-sessions" label="Planned sessions" optional>
          <input id="tp-sessions" className="input" inputMode="numeric" autoComplete="off" value={planned} onChange={(e) => setPlanned(e.target.value.replace(/\D/g, ''))} />
        </Field>
        <Field id="tp-start" label="Started">
          <input id="tp-start" className="input" type="date" value={started} max={todayISO()} onChange={(e) => setStarted(e.target.value)} />
        </Field>
      </div>
      <Field id="tp-disc" label="Discipline" optional hint="Each discipline keeps its own plan for the patient">
        <select id="tp-disc" className="input" value={disc} onChange={(e) => setDiscipline(e.target.value)}>
          <option value="">Not set</option>
          {DISCIPLINES.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
        </select>
      </Field>
      <Field id="tp-referrer" label="Referred by" optional>
        <ReferrerPicker id="tp-referrer" value={referrer} onChange={setReferrer} />
      </Field>
      <p className="muted small">Sessions done are counted from this patient's visits since the start date.</p>
      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
      {save.isError ? <p className="alert alert-error" role="alert">Couldn't save the plan. {friendlyError(save.error)}</p> : null}
      <button type="submit" className="btn btn-primary btn-block" disabled={!online || save.isPending}>{plan ? 'Save changes' : 'Start plan'}</button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Ending a plan: completed (goals met) or discharged (stopped for another reason)
// ---------------------------------------------------------------------------

function EndPlanForm({ plan, onDone }: { plan: TreatmentPlan; onDone: () => void }) {
  const online = useOnline();
  const set = useSetPlanStatus();
  const [status, setStatus] = useState<Exclude<PlanStatus, 'active'>>('completed');
  const [endedOn, setEndedOn] = useState(todayISO());
  const [summary, setSummary] = useState(plan.outcome_summary ?? '');
  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      if (await attempt(() => set.mutateAsync({ id: plan.id, patientId: plan.patient_id, status, summary, endedOn }))) onDone();
    }}>
      <div className="segmented segmented-2" role="radiogroup" aria-label="How the plan ended">
        {(['completed', 'discharged'] as const).map((s) => (
          <button key={s} type="button" role="radio" aria-checked={status === s} className={`seg${status === s ? ' is-active' : ''}`} onClick={() => setStatus(s)}>
            {PLAN_STATUS_LABELS[s]}
          </button>
        ))}
      </div>
      <p className="muted small">{status === 'completed' ? 'Goals met, or the planned sessions are done.' : 'Treatment stopped early: referred on, stopped coming, or another reason.'}</p>
      <Field id="tp-end" label="Date">
        <input id="tp-end" className="input" type="date" value={endedOn} min={plan.started_on} max={todayISO()} onChange={(e) => setEndedOn(e.target.value)} />
      </Field>
      <Field id="tp-summary" label="Outcome" optional hint="How it went. Used later for the report to the referring doctor.">
        <textarea id="tp-summary" className="input" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} />
      </Field>
      {set.isError ? <p className="alert alert-error" role="alert">{friendlyError(set.error)}</p> : null}
      <button type="submit" className="btn btn-primary btn-block" disabled={!online || set.isPending}>Mark as {PLAN_STATUS_LABELS[status].toLowerCase()}</button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Recording one session's scores
// ---------------------------------------------------------------------------

function ScoresForm({ patientId, plans, recentRom, onDone }: { patientId: string; plans: TreatmentPlan[]; recentRom: RomRow[]; onDone: () => void }) {
  const online = useOnline();
  const add = useAddMeasures();
  const active = plans.filter((p) => p.status === 'active');
  const [planId, setPlanId] = useState(active[0]?.id ?? '');
  const [date, setDate] = useState(todayISO());
  const [pain, setPain] = useState<number | null>(null);
  // Start with the movements measured last time, so a follow-up is quick
  const [rom, setRom] = useState<RomRow[]>(recentRom.length ? recentRom : [{ movement: '', side: '', degrees: '' }]);
  const [fn, setFn] = useState<FnRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const setRomRow = (i: number, patch: Partial<RomRow>) => setRom((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const unusedScales = FUNCTION_SCALES.filter((s) => !fn.some((f) => f.scale === s.label));

  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      const { measures, error: err } = scoresFromForm(pain, rom, fn);
      setError(err);
      if (err) return;
      if (await attempt(() => add.mutateAsync({ patientId, planId: planId || null, measuredOn: date, measures }))) onDone();
    }}>
      <div className="row-2">
        <Field id="sc-date" label="Date">
          <input id="sc-date" className="input" type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field id="sc-plan" label="Treatment plan" optional>
          <select id="sc-plan" className="input" value={planId} onChange={(e) => setPlanId(e.target.value)}>
            <option value="">Not linked</option>
            {plans.map((p) => <option key={p.id} value={p.id}>{p.condition}{p.status !== 'active' ? ` (${PLAN_STATUS_LABELS[p.status].toLowerCase()})` : ''}</option>)}
          </select>
        </Field>
      </div>

      <fieldset className="score-group">
        <legend>Pain now (0 = none, 10 = worst imaginable)</legend>
        <div className="pain-scale" role="radiogroup" aria-label="Pain score">
          {Array.from({ length: 11 }, (_, v) => (
            <button key={v} type="button" role="radio" aria-checked={pain === v} className={`pain-btn${pain === v ? ' is-active' : ''}`}
              onClick={() => setPain(pain === v ? null : v)}>{v}</button>
          ))}
        </div>
      </fieldset>

      <fieldset className="score-group">
        <legend>Range of motion (degrees)</legend>
        <datalist id="rom-movements">{ROM_MOVEMENTS.map((m) => <option key={m} value={m} />)}</datalist>
        {rom.map((r, i) => (
          <div key={i} className="rom-row">
            <input className="input" list="rom-movements" placeholder="Movement" aria-label={`Movement ${i + 1}`} value={r.movement} onChange={(e) => setRomRow(i, { movement: e.target.value })} />
            <select className="input" aria-label={`Side ${i + 1}`} value={r.side} onChange={(e) => setRomRow(i, { side: e.target.value as RomRow['side'] })}>
              <option value="">–</option><option value="left">Left</option><option value="right">Right</option>
            </select>
            <input className="input" inputMode="decimal" placeholder="°" aria-label={`Degrees ${i + 1}`} value={r.degrees} onChange={(e) => setRomRow(i, { degrees: e.target.value })} />
            <button type="button" className="icon-btn" aria-label={`Remove movement ${i + 1}`} onClick={() => setRom((rows) => rows.filter((_, j) => j !== i))}><Icon name="close" size={20} /></button>
          </div>
        ))}
        <button type="button" className="btn btn-link" onClick={() => setRom((rows) => [...rows, { movement: '', side: '', degrees: '' }])}>+ Add a movement</button>
      </fieldset>

      <fieldset className="score-group">
        <legend>Function</legend>
        {fn.map((f, i) => {
          const s = FUNCTION_SCALES.find((x) => x.label === f.scale)!;
          return (
            <div key={f.scale} className="fn-row">
              <label htmlFor={`sc-fn-${i}`}><strong>{s.label}</strong> <span className="muted small">{s.name} · {s.hint}</span></label>
              <input id={`sc-fn-${i}`} className="input" inputMode="decimal" value={f.value} onChange={(e) => setFn((rows) => rows.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
              <button type="button" className="icon-btn" aria-label={`Remove ${s.label}`} onClick={() => setFn((rows) => rows.filter((_, j) => j !== i))}><Icon name="close" size={20} /></button>
            </div>
          );
        })}
        {unusedScales.length ? (
          <select className="input" aria-label="Add a functional score" value="" onChange={(e) => e.target.value && setFn((rows) => [...rows, { scale: e.target.value, value: '' }])}>
            <option value="">+ Add a functional score…</option>
            {unusedScales.map((s) => <option key={s.label} value={s.label}>{s.label}: {s.name}</option>)}
          </select>
        ) : null}
      </fieldset>

      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
      {add.isError ? <p className="alert alert-error" role="alert">Couldn't save the scores. {friendlyError(add.error)}</p> : null}
      <button type="submit" className="btn btn-primary btn-block" disabled={!online || add.isPending}>Save scores</button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// The section on the clinical record
// ---------------------------------------------------------------------------

function PlanCard({ plan, onEdit, onEnd }: { plan: TreatmentPlan; onEdit: () => void; onEnd: () => void }) {
  const online = useOnline();
  const reopen = useSetPlanStatus();
  const frac = sessionsFraction(plan);
  const active = plan.status === 'active';
  const referrers = useReferrers();
  const ref = plan.referrer_id ? referrers.data?.find((x) => x.id === plan.referrer_id) : undefined;
  return (
    <article className={`plan card${active ? '' : ' plan-ended'}`}>
      <div className="plan-head">
        <h3>{plan.condition}</h3>
        <span className={`pill ${active ? 'pill-blue' : plan.status === 'completed' ? 'pill-green' : 'pill-grey'}`}>{PLAN_STATUS_LABELS[plan.status]}</span>
      </div>
      {plan.icd10_codes.length ? (
        <ul className="code-chips">{plan.icd10_codes.map((c) => <li key={c} className="code-chip" style={{ paddingRight: 10 }}><strong>{c}</strong>{codeLabel(c) ? <span className="small"> {codeLabel(c)}</span> : null}</li>)}</ul>
      ) : null}
      <div className="plan-sessions">
        <span><strong>{sessionsText(plan)}</strong> <span className="muted small">· since {formatDate(plan.started_on)}{plan.ended_on ? `, ended ${formatDate(plan.ended_on)}` : ''}</span></span>
        {frac !== null ? (
          <span className="progress-bar" role="progressbar" aria-label="Sessions done" aria-valuemin={0} aria-valuemax={plan.planned_sessions ?? 0} aria-valuenow={plan.sessions_done}>
            <span style={{ width: `${Math.round(frac * 100)}%` }} />
          </span>
        ) : null}
      </div>
      {plan.discipline || plan.author_name ? <p className="small plan-discipline">{[disciplineLabel(plan.discipline), plan.author_name ? `by ${plan.author_name}` : null].filter(Boolean).join(' · ')}</p> : null}
      {ref ? <p className="small"><span className="muted">Referred by</span> {referrerLabel(ref)}</p> : null}
      {plan.goals ? <div><p className="small muted plan-label">Goals</p><p className="pre">{plan.goals}</p></div> : null}
      {plan.outcome_summary ? <div><p className="small muted plan-label">Outcome</p><p className="pre">{plan.outcome_summary}</p></div> : null}
      <div className="note-actions">
        {active ? (
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onEdit}>Edit</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onEnd}>Complete or discharge</button>
            <Link className="btn btn-secondary btn-sm" to={`/patients/${plan.patient_id}/letters/new?plan=${plan.id}`}>Write report</Link>
          </>
        ) : (
          <>
            <Link className="btn btn-secondary btn-sm" to={`/patients/${plan.patient_id}/letters/new?plan=${plan.id}`}>Write discharge report</Link>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!online || reopen.isPending}
              onClick={() => void attempt(() => reopen.mutateAsync({ id: plan.id, patientId: plan.patient_id, status: 'active' }))}>Reopen</button>
          </>
        )}
      </div>
      {reopen.isError ? <p className="alert alert-error" role="alert">{friendlyError(reopen.error)}</p> : null}
    </article>
  );
}

function ScoresTable({ measures, patientId }: { measures: OutcomeMeasure[]; patientId: string }) {
  const del = useDeleteMeasure();
  const online = useOnline();
  const rows = [...measures].sort((a, b) => b.measured_on.localeCompare(a.measured_on) || b.created_at.localeCompare(a.created_at));
  const recent = (m: OutcomeMeasure) => Date.now() - Date.parse(m.created_at) < 23.5 * 3600_000;
  return (
    <details className="scores-table card">
      <summary>All scores as a table ({rows.length})</summary>
      <div className="table-wrap">
        <table>
          <thead><tr><th scope="col">Date</th><th scope="col">Measure</th><th scope="col" className="num">Score</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id}>
                <td>{formatDate(m.measured_on)}</td>
                <td>{seriesTitle(m)}</td>
                <td className="num">{formatScore(Number(m.value), m.kind === 'rom' ? '°' : m.unit ?? '')}</td>
                <td>{recent(m) ? (
                  <button type="button" className="btn btn-link btn-danger-text" disabled={!online || del.isPending}
                    onClick={() => { if (window.confirm(`Remove ${seriesTitle(m)} ${formatScore(Number(m.value), m.unit ?? '')} from ${formatDate(m.measured_on)}? Only for a score typed wrongly; the change log keeps a copy.`)) void attempt(() => del.mutateAsync({ id: m.id, patientId })); }}>Remove</button>
                ) : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {del.isError ? <p className="alert alert-error" role="alert">{friendlyError(del.error)}</p> : null}
    </details>
  );
}

export function TreatmentSection({ patientId, patientReferrer, plans, measures }: { patientId: string; patientReferrer: string | null; plans: TreatmentPlan[]; measures: OutcomeMeasure[] }) {
  const [sheet, setSheet] = useState<null | { kind: 'new' } | { kind: 'edit'; plan: TreatmentPlan } | { kind: 'end'; plan: TreatmentPlan } | { kind: 'scores' }>(null);
  const [showEnded, setShowEnded] = useState(false);
  const active = plans.filter((p) => p.status === 'active');
  const ended = plans.filter((p) => p.status !== 'active');
  const series = useMemo(() => buildSeries(measures), [measures]);
  // Movements measured on the latest day, to prefill the next session's form
  const recentRom = useMemo(() => {
    const rom = measures.filter((m) => m.kind === 'rom');
    const lastDay = rom.reduce((d, m) => (m.measured_on > d ? m.measured_on : d), '');
    return rom.filter((m) => m.measured_on === lastDay).map((m) => ({ movement: m.label, side: (m.side ?? '') as RomRow['side'], degrees: '' }));
  }, [measures]);
  const close = () => setSheet(null);

  return (
    <>
      <section className="section">
        <div className="section-head">
          <h2>Treatment plan</h2>
          <button type="button" className="btn btn-link" onClick={() => setSheet({ kind: 'new' })}>+ Plan</button>
        </div>
        {plans.length === 0 ? (
          <EmptyState icon="calendar" title="No treatment plan yet">Start one with <strong>+ Plan</strong>: the condition, goals and how many sessions you expect. Sessions done are counted from visits.</EmptyState>
        ) : (
          <div className="plans">
            {active.map((p) => <PlanCard key={p.id} plan={p} onEdit={() => setSheet({ kind: 'edit', plan: p })} onEnd={() => setSheet({ kind: 'end', plan: p })} />)}
            {active.length === 0 ? <p className="muted">No active plan. Earlier plans are below.</p> : null}
            {ended.length ? (
              <>
                <button type="button" className="btn btn-link" aria-expanded={showEnded} onClick={() => setShowEnded((v) => !v)}>
                  {showEnded ? 'Hide' : 'Show'} earlier plans ({ended.length})
                </button>
                {showEnded ? ended.map((p) => <PlanCard key={p.id} plan={p} onEdit={() => undefined} onEnd={() => undefined} />) : null}
              </>
            ) : null}
          </div>
        )}
      </section>

      <section className="section">
        <div className="section-head">
          <h2>Progress</h2>
          <button type="button" className="btn btn-link" onClick={() => setSheet({ kind: 'scores' })}>+ Add scores</button>
        </div>
        {series.length === 0 ? (
          <EmptyState icon="chart" title="No scores yet">Record pain, range of motion and outcome scales (Barthel, Berg, MoCA, FOIS, hearing and more) with <strong>+ Add scores</strong>. Each one is charted over time here.</EmptyState>
        ) : (
          <>
            <div className="charts">{series.map((s) => <ProgressChart key={s.key} series={s} />)}</div>
            <ScoresTable measures={measures} patientId={patientId} />
          </>
        )}
      </section>

      <Sheet open={sheet?.kind === 'new' || sheet?.kind === 'edit'} onClose={close} title={sheet?.kind === 'edit' ? 'Edit treatment plan' : 'New treatment plan'}>
        {sheet?.kind === 'new' ? <PlanForm patientId={patientId} defaultReferrer={patientReferrer} onDone={close} /> : null}
        {sheet?.kind === 'edit' ? <PlanForm patientId={patientId} plan={sheet.plan} defaultReferrer={patientReferrer} onDone={close} /> : null}
      </Sheet>
      <Sheet open={sheet?.kind === 'end'} onClose={close} title="End treatment plan">
        {sheet?.kind === 'end' ? <EndPlanForm plan={sheet.plan} onDone={close} /> : null}
      </Sheet>
      <Sheet open={sheet?.kind === 'scores'} onClose={close} title="Add scores">
        {sheet?.kind === 'scores' ? <ScoresForm patientId={patientId} plans={plans} recentRom={recentRom} onDone={close} /> : null}
      </Sheet>
    </>
  );
}
