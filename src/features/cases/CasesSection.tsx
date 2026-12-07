import { Link } from 'react-router';
import { useCases } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDate } from '../../lib/dates';
import { disciplineLabel } from '../../lib/disciplines';
import { ASSESSMENT_LABEL, CHECKLIST, nextStep, sessionsText } from '../../lib/cases';
import type { CaseRow } from '../../lib/types';
import { EmptyState } from '../../ui/EmptyState';

export function CaseCard({ c }: { c: CaseRow }) {
  const next = nextStep(c);
  const low = c.sessions_allocated > 0 && c.sessions_balance <= 2;
  return (
    <Link to={`/patients/${c.patient_id}/cases/${c.id}`} className={`card case-card${c.active ? '' : ' is-inactive'}`}>
      <div className="case-head">
        <strong>{disciplineLabel(c.discipline) ?? c.discipline}</strong>
        <span className={`pill ${c.active ? 'pill-blue' : 'pill-grey'}`}>{c.active ? 'Active' : 'Not active'}</span>
      </div>
      <span className="muted small">{[c.therapist_name ?? 'No therapist yet', `since ${formatDate(c.start_date)}`, c.diagnosis].filter(Boolean).join(' · ')}</span>
      <span className={`small${low ? ' text-red' : ''}`}>{sessionsText(c)}</span>
      {c.authorisation_id ? (
        <span className="muted small">PMB {c.auth_reference ?? '(no number)'} · {c.funder_name} · {c.auth_from ? formatDate(c.auth_from) : ''}–{c.auth_to ? formatDate(c.auth_to) : ''}</span>
      ) : null}
      <span className="case-progress">
        <span className="progress-bar" aria-hidden="true"><span style={{ width: `${c.pct_complete}%` }} /></span>
        <span className="small">{c.pct_complete}% · {next ? `next: ${next}` : 'all steps done'}</span>
      </span>
      <span className="muted small">Assessment invoice: {ASSESSMENT_LABEL[c.assessment_invoice]}{c.commission ? ' · commission' : ''}{c.action_note ? ` · “${c.action_note}”` : ''}</span>
    </Link>
  );
}

/** On the patient page: one card per discipline the patient is (or was) seen in. */
export function CasesSection({ patientId }: { patientId: string }) {
  const q = useCases(patientId);
  const active = (q.data ?? []).filter((c) => c.active);
  const ended = (q.data ?? []).filter((c) => !c.active);
  return (
    <section className="section">
      <div className="section-head">
        <h2>Cases</h2>
        <Link className="btn btn-link" to={`/patients/${patientId}/cases/new`}>+ Case</Link>
      </div>
      {q.isError ? <p className="alert alert-error">{friendlyError(q.error)}</p> : null}
      {q.data && q.data.length === 0 ? (
        <EmptyState icon="idCard" title="No cases yet">Add a case for each discipline treating this patient: therapist, sessions, PMB authorisation and the {CHECKLIST.length}-step status.</EmptyState>
      ) : null}
      <div className="case-list">{active.map((c) => <CaseCard key={c.id} c={c} />)}</div>
      {ended.length ? (
        <details className="case-ended">
          <summary className="small">Earlier cases ({ended.length})</summary>
          <div className="case-list">{ended.map((c) => <CaseCard key={c.id} c={c} />)}</div>
        </details>
      ) : null}
    </section>
  );
}

