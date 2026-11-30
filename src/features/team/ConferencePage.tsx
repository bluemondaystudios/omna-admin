import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { useClinicalRecord, useDeleteDraftConference, usePatient, useSaveConference, useSetActionDone, useStaffList } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDate, formatDateTime, todayISO } from '../../lib/dates';
import { attempt } from '../../lib/attempt';
import { canSeeClinical } from '../../lib/roles';
import { DISCIPLINES, disciplineLabel } from '../../lib/disciplines';
import { patientName } from '../../lib/patientDisplay';
import { isOverdue } from '../../lib/team';
import { useOnline } from '../../lib/useOnline';
import type { ActionInput, CaseConference, StaffMember } from '../../lib/types';
import { useStaff } from '../auth/StaffContext';
import { PageHeader } from '../../ui/PageHeader';
import { Field } from '../../ui/Field';
import { ActionBar } from '../../ui/ActionBar';
import { Icon } from '../../ui/Icon';

const blankAction = (): ActionInput => ({ description: '', discipline: null, assigned_to: null, due_on: null });

function Editor({ patientId, conference, clinicians }: { patientId: string; conference?: CaseConference; clinicians: StaffMember[] }) {
  const navigate = useNavigate();
  const online = useOnline();
  const save = useSaveConference();
  const del = useDeleteDraftConference();
  const me = clinicians.find((c) => c.is_me);
  const [id, setId] = useState<string | null>(conference?.id ?? null);
  const [heldOn, setHeldOn] = useState(conference?.held_on ?? todayISO());
  const [attendees, setAttendees] = useState<string[]>(conference?.attendees ?? (me ? [me.user_id] : []));
  const [others, setOthers] = useState(conference?.others ?? '');
  const [discussion, setDiscussion] = useState(conference?.discussion ?? '');
  const [decisions, setDecisions] = useState(conference?.decisions ?? '');
  const [actions, setActions] = useState<ActionInput[]>(conference?.actions.map(({ description, discipline, assigned_to, due_on }) => ({ description, discipline, assigned_to, due_on })) ?? [blankAction()]);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const back = `/patients/${patientId}/team`;
  const setAction = (i: number, patch: Partial<ActionInput>) => setActions((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const submit = async (finalise: boolean) => {
    if (finalise && !discussion.trim()) return setError('Write what was discussed before finalising.');
    if (finalise && !window.confirm('Finalise this case conference? It can’t be changed afterwards; its actions can still be ticked off.')) return;
    setError(null);
    let newId: string | undefined;
    const ok = await attempt(async () => (newId = await save.mutateAsync({ id, patientId, heldOn, attendees, others, discussion, decisions, actions, finalise })));
    if (!ok) return;
    if (finalise) navigate(back);
    else { setId(newId!); setSavedAt(new Date().toISOString()); }
  };

  return (
    <form className="form has-action-bar" noValidate onSubmit={(e) => { e.preventDefault(); void submit(false); }}>
      <fieldset className="fieldset card">
        <legend>Meeting</legend>
        <Field id="cc-date" label="Date">
          <input id="cc-date" className="input" type="date" value={heldOn} max={todayISO()} onChange={(e) => setHeldOn(e.target.value)} />
        </Field>
        <div className="field">
          <span className="label">Team members present</span>
          <div className="attendees">
            {clinicians.map((c) => (
              <label key={c.user_id} className="check">
                <input type="checkbox" checked={attendees.includes(c.user_id)}
                  onChange={(e) => setAttendees((xs) => (e.target.checked ? [...xs, c.user_id] : xs.filter((x) => x !== c.user_id)))} />
                {c.display_name}{disciplineLabel(c.discipline) ? <span className="muted small"> · {disciplineLabel(c.discipline)}</span> : null}
              </label>
            ))}
          </div>
        </div>
        <Field id="cc-others" label="Others present" optional hint="E.g. “Mrs Ndlovu (daughter), Discovery case manager”">
          <input id="cc-others" className="input" autoComplete="off" value={others} onChange={(e) => setOthers(e.target.value)} />
        </Field>
      </fieldset>

      <fieldset className="fieldset card">
        <legend>Notes</legend>
        <Field id="cc-discussion" label="Discussion" hint="Each discipline's update, concerns, the patient's and family's views">
          <textarea id="cc-discussion" className="input note-input" rows={7} value={discussion} onChange={(e) => setDiscussion(e.target.value)} />
        </Field>
        <Field id="cc-decisions" label="Decisions" optional hint="E.g. “Continue both plans for 4 weeks; review discharge on 15 Jan”">
          <textarea id="cc-decisions" className="input" rows={3} value={decisions} onChange={(e) => setDecisions(e.target.value)} />
        </Field>
      </fieldset>

      <section className="section">
        <h2>Actions</h2>
        {actions.map((a, i) => (
          <article key={i} className="card action-card">
            <Field id={`ca-desc-${i}`} label={`Action ${i + 1}`}>
              <input id={`ca-desc-${i}`} className="input" autoComplete="off" value={a.description} onChange={(e) => setAction(i, { description: e.target.value })} />
            </Field>
            <div className="row-2">
              <Field id={`ca-disc-${i}`} label="Discipline" optional>
                <select id={`ca-disc-${i}`} className="input" value={a.discipline ?? ''} onChange={(e) => setAction(i, { discipline: e.target.value || null })}>
                  <option value="">—</option>
                  {DISCIPLINES.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                </select>
              </Field>
              <Field id={`ca-who-${i}`} label="Who" optional>
                <select id={`ca-who-${i}`} className="input" value={a.assigned_to ?? ''}
                  onChange={(e) => { const who = clinicians.find((c) => c.user_id === e.target.value); setAction(i, { assigned_to: e.target.value || null, discipline: a.discipline ?? who?.discipline ?? null }); }}>
                  <option value="">—</option>
                  {clinicians.map((c) => <option key={c.user_id} value={c.user_id}>{c.display_name}</option>)}
                </select>
              </Field>
            </div>
            <div className="row-with-action">
              <Field id={`ca-due-${i}`} label="Due" optional>
                <input id={`ca-due-${i}`} className="input" type="date" value={a.due_on ?? ''} onChange={(e) => setAction(i, { due_on: e.target.value || null })} />
              </Field>
              <button type="button" className="btn btn-link btn-danger-text" onClick={() => setActions((xs) => xs.filter((_, j) => j !== i))}>Remove</button>
            </div>
          </article>
        ))}
        <button type="button" className="btn btn-secondary btn-block" onClick={() => setActions((xs) => [...xs, blankAction()])}><Icon name="plus" size={20} /> Add an action</button>
      </section>

      {savedAt ? <p className="muted small" role="status">Draft saved {formatDateTime(savedAt)}. Only you can see it until it's finalised.</p> : null}
      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
      {save.isError ? <p className="alert alert-error" role="alert">Couldn't save. {friendlyError(save.error)}</p> : null}
      {id ? (
        <button type="button" className="btn btn-link btn-danger-text" disabled={!online || del.isPending}
          onClick={async () => { if (window.confirm('Delete this draft case conference?') && (await attempt(() => del.mutateAsync({ id, patientId })))) navigate(back); }}>Delete draft</button>
      ) : null}
      <ActionBar>
        <button type="submit" className="btn btn-secondary" disabled={!online || save.isPending}>Save draft</button>
        <button type="button" className="btn btn-primary grow" disabled={!online || save.isPending} onClick={() => void submit(true)}>Finalise</button>
      </ActionBar>
    </form>
  );
}

function Finalised({ c, patientId }: { c: CaseConference; patientId: string }) {
  const online = useOnline();
  const done = useSetActionDone();
  const today = todayISO();
  return (
    <>
      <dl className="details card">
        <div><dt>Date</dt><dd>{formatDate(c.held_on)}</dd></div>
        <div><dt>Present</dt><dd>{[c.attendee_names.join(', '), c.others].filter(Boolean).join('; ') || '—'}</dd></div>
        <div><dt>Recorded by</dt><dd>{c.author_name ?? 'unknown'} · finalised {formatDateTime(c.finalised_at!)}</dd></div>
      </dl>
      <section className="section">
        <h2>Discussion</h2>
        <p className="card note-body pad">{c.discussion}</p>
      </section>
      {c.decisions ? (
        <section className="section">
          <h2>Decisions</h2>
          <p className="card note-body pad">{c.decisions}</p>
        </section>
      ) : null}
      <section className="section">
        <h2>Actions</h2>
        {c.actions.length === 0 ? <p className="muted">No actions were recorded.</p> : (
          <ul className="list card">
            {c.actions.map((a) => (
              <li key={a.id} className="list-row action-row">
                <input type="checkbox" className="action-check" aria-label={`Done: ${a.description}`} checked={!!a.done_at} disabled={!online || done.isPending}
                  onChange={(e) => void attempt(() => done.mutateAsync({ id: a.id, patientId, done: e.target.checked }))} />
                <span className="list-main">
                  <strong className={a.done_at ? 'struck' : undefined}>{a.description}</strong>
                  <span className="muted small">
                    {[disciplineLabel(a.discipline), a.assigned_name, a.due_on ? `due ${formatDate(a.due_on)}` : null, a.done_at ? `done ${formatDate(a.done_at.slice(0, 10))}` : null].filter(Boolean).join(' · ')}
                    {isOverdue(a, today) ? <span className="text-red"> · overdue</span> : null}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {done.isError ? <p className="alert alert-error" role="alert">{friendlyError(done.error)}</p> : null}
      </section>
      <p className="muted small">A finalised case conference can't be changed. Record a new one for the next meeting.</p>
    </>
  );
}

export function ConferencePage() {
  const { id, conferenceId } = useParams();
  const staff = useStaff();
  const allowed = canSeeClinical(staff);
  const patient = usePatient(id);
  const record = useClinicalRecord(id, allowed);
  const staffList = useStaffList();
  if (!allowed) return <Navigate to={`/patients/${id}`} replace />;
  if (patient.isError || record.isError) return <p className="alert alert-error">{friendlyError(patient.error ?? record.error)}</p>;
  if (!patient.data || !record.data || !staffList.data) return <div className="page" aria-busy="true" />;
  const c = conferenceId ? (record.data.conferences ?? []).find((x) => x.id === conferenceId) : undefined;
  if (conferenceId && !c) return <Navigate to={`/patients/${id}/team`} replace />;
  const clinicians = staffList.data.filter((s) => s.role === 'clinician' && s.active);
  return (
    <div className="page">
      <PageHeader title={c?.finalised_at ? 'Case conference' : conferenceId ? 'Case conference (draft)' : 'New case conference'} back={`/patients/${id}/team`} sub={patientName(patient.data)} />
      {c?.finalised_at ? <Finalised c={c} patientId={patient.data.id} /> : <Editor patientId={patient.data.id} conference={c} clinicians={clinicians} />}
    </div>
  );
}
