import { Link, Navigate, useParams } from 'react-router';
import { useAuthorisations, useClinicalRecord, usePatient, useSetActionDone, useStaffList } from '../../lib/api';
import { AUTH_STATUS } from '../../lib/funding';
import { FunderReportsSection } from '../funding/FunderReportsSection';
import { friendlyError } from '../../lib/supabase';
import { formatDate, todayISO } from '../../lib/dates';
import { attempt } from '../../lib/attempt';
import { canSeeClinical } from '../../lib/roles';
import { disciplineLabel, disciplinesOverlap } from '../../lib/disciplines';
import { patientName } from '../../lib/patientDisplay';
import { buildSeries, seriesChange, sessionsText } from '../../lib/progress';
import { involvedClinicians, isOverdue, openActions, plansByDiscipline } from '../../lib/team';
import { useOnline } from '../../lib/useOnline';
import type { CaseConference, OutcomeMeasure, TreatmentPlan } from '../../lib/types';
import { useStaff } from '../auth/StaffContext';
import { PageHeader } from '../../ui/PageHeader';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';

function PlanSummary({ plan, measures }: { plan: TreatmentPlan; measures: OutcomeMeasure[] }) {
  const series = buildSeries(measures, plan.id);
  return (
    <div className="team-plan">
      <strong>{plan.condition}</strong>
      <span className="muted small">{sessionsText(plan)}{plan.author_name ? ` · ${plan.author_name}` : ''}</span>
      {plan.goals ? (
        <ul className="plain-list small team-goals">{plan.goals.split('\n').filter((g) => g.trim()).map((g, i) => <li key={i}>{g}</li>)}</ul>
      ) : <p className="muted small">No goals written yet.</p>}
      {series.length ? (
        <ul className="plain-list small team-scores">
          {series.map((s) => <li key={s.key}><strong>{s.title}</strong>: {seriesChange(s)?.text ?? `${s.points[0]!.value}${s.unit === '°' ? '°' : s.unit} (once)`}</li>)}
        </ul>
      ) : null}
    </div>
  );
}

function ConferenceItem({ c, patientId }: { c: CaseConference; patientId: string }) {
  const draft = !c.finalised_at;
  return (
    <li>
      <Link to={`/patients/${patientId}/conferences/${c.id}`} className="list-row">
        <span className="list-icon"><Icon name="users" /></span>
        <span className="list-main">
          <strong>{formatDate(c.held_on)}{draft ? ' · draft' : ''}</strong>
          <span className="muted small">{[c.attendee_names.join(', '), c.others].filter(Boolean).join(' · ') || 'No attendees recorded'}</span>
        </span>
        {draft ? <span className="pill pill-gold">Draft</span> : <span className="muted small">{c.actions.length} action{c.actions.length === 1 ? '' : 's'}</span>}
        <Icon name="chevron" className="muted" />
      </Link>
    </li>
  );
}

export function TeamPage() {
  const { id } = useParams();
  const staff = useStaff();
  const allowed = canSeeClinical(staff);
  const online = useOnline();
  const patient = usePatient(id);
  const record = useClinicalRecord(id, allowed);
  const staffList = useStaffList();
  const done = useSetActionDone();
  const auths = useAuthorisations(id ?? null, allowed && !!id);
  if (!allowed) return <Navigate to={`/patients/${id}`} replace />;
  if (patient.isError || record.isError) return <p className="alert alert-error">{friendlyError(patient.error ?? record.error)}</p>;
  if (!patient.data || !record.data) return <div className="page" aria-busy="true" />;
  const p = patient.data;
  const plans = record.data.plans ?? [];
  const conferences = record.data.conferences ?? [];
  const groups = plansByDiscipline(plans);
  const team = involvedClinicians(record.data.notes, plans, staffList.data ?? []);
  const actions = openActions(conferences);
  const today = todayISO();

  return (
    <div className="page">
      <PageHeader title={patientName(p)} back={`/patients/${p.id}/clinical`} sub={[p.file_no, 'Team view'].filter(Boolean).join(' · ')}>
        <Link className="btn btn-primary btn-sm" to={`/patients/${p.id}/conferences/new`}><Icon name="plus" size={20} /> Case conference</Link>
      </PageHeader>

      <section className="section">
        <h2>Who's involved</h2>
        {team.length === 0 ? <p className="muted">No one has written a plan or signed a note for this patient yet.</p> : (
          <ul className="team-chips">
            {team.map((m) => (
              <li key={m.name} className="team-chip">
                <strong>{m.name}</strong>
                <span className="small">{[disciplineLabel(m.discipline), m.role].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section">
        <h2>Plans by discipline</h2>
        {groups.length === 0 ? (
          <EmptyState icon="calendar" title="No active plans">Each discipline starts its plan on the clinical record with <strong>+ Plan</strong>. They appear here side by side.</EmptyState>
        ) : (
          <div className="team-grid">
            {groups.map((g) => (
              <article key={g.label} className="card team-col">
                <h3 className="team-col-head">{g.label}</h3>
                {(auths.data ?? []).filter((a) => a.status !== 'cancelled' && a.status !== 'expired' && disciplinesOverlap(a.discipline, g.discipline)).map((a) => (
                  <p key={a.id} className={`small team-funding team-funding-${AUTH_STATUS[a.status].tone}`}>Funded: {a.sessions_used} of {a.sessions_authorised} · {a.funder_name}{a.status !== 'active' ? ` · ${AUTH_STATUS[a.status].label.toLowerCase()}` : ''}</p>
                ))}
                {g.plans.map((pl) => <PlanSummary key={pl.id} plan={pl} measures={record.data!.measures ?? []} />)}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <h2>Open actions ({actions.length})</h2>
        {actions.length === 0 ? <p className="muted">No open actions. Actions agreed at a case conference appear here until they're ticked off.</p> : (
          <ul className="list card">
            {actions.map((a) => (
              <li key={a.id} className="list-row action-row">
                <input type="checkbox" className="action-check" aria-label={`Done: ${a.description}`} disabled={!online || done.isPending}
                  onChange={() => void attempt(() => done.mutateAsync({ id: a.id, patientId: p.id, done: true }))} />
                <span className="list-main">
                  <strong>{a.description}</strong>
                  <span className="muted small">
                    {[disciplineLabel(a.discipline), a.assigned_name, a.due_on ? `due ${formatDate(a.due_on)}` : null].filter(Boolean).join(' · ')}
                    {isOverdue(a, today) ? <span className="text-red"> · overdue</span> : null}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {done.isError ? <p className="alert alert-error" role="alert">{friendlyError(done.error)}</p> : null}
      </section>

      <FunderReportsSection patientId={p.id} reports={record.data.funder_reports ?? []} />

      <section className="section">
        <h2>Case conferences</h2>
        {conferences.length === 0 ? (
          <EmptyState icon="users" title="No case conferences yet">Record a team meeting about {p.first_name} with <strong>Case conference</strong>: who was there, what was discussed and decided, and who does what by when.</EmptyState>
        ) : (
          <ul className="list card">{conferences.map((c) => <ConferenceItem key={c.id} c={c} patientId={p.id} />)}</ul>
        )}
      </section>
      <p className="muted small">Opening this view is logged, like the clinical record.</p>
    </div>
  );
}
