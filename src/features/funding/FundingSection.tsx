import { useState } from 'react';
import { Link } from 'react-router';
import { useAuthorisations, useCancelAuthorisation, useSaveAuthorisation } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { addDays, formatDate, todayISO } from '../../lib/dates';
import { attempt } from '../../lib/attempt';
import { useOnline } from '../../lib/useOnline';
import { DISCIPLINES } from '../../lib/disciplines';
import { AUTH_STATUS, authTitle, needsAttention, usageFraction, usageText } from '../../lib/funding';
import type { AuthorisationUsage } from '../../lib/types';
import { Sheet } from '../../ui/Sheet';
import { Field } from '../../ui/Field';
import { FunderPicker } from './FundersPage';

const blank = (s: string) => (s.trim() === '' ? null : s.trim());

function AuthorisationForm({ patientId, auth, onDone }: { patientId: string; auth?: AuthorisationUsage & { sessions_used_before?: number }; onDone: () => void }) {
  const online = useOnline();
  const save = useSaveAuthorisation();
  const [v, setV] = useState({
    funder_id: auth?.funder_id ?? '', discipline: auth?.discipline ?? '', reference: auth?.reference ?? '',
    sessions: auth ? String(auth.sessions_authorised) : '', before: '0', from: auth?.valid_from ?? todayISO(), to: auth?.valid_to ?? addDays(todayISO(), 90),
    cm_name: auth?.case_manager_name ?? '', cm_email: auth?.case_manager_email ?? '', cm_phone: auth?.case_manager_phone ?? '', notes: auth?.notes ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      const n = Number(v.sessions);
      const before = v.before.trim() === '' ? 0 : Number(v.before);
      if (!v.funder_id) return setError('Choose the funder.');
      if (!v.discipline) return setError('Choose the discipline the sessions are for.');
      if (!Number.isInteger(n) || n < 1 || n > 500) return setError('Enter the number of sessions authorised (1 to 500).');
      if (!Number.isInteger(before) || before < 0) return setError('Sessions already used should be 0 or more.');
      if (!v.from || !v.to || v.to < v.from) return setError('The end date must be on or after the start date.');
      setError(null);
      const values = {
        patient_id: patientId, funder_id: v.funder_id, discipline: v.discipline, reference: blank(v.reference), sessions_authorised: n, sessions_used_before: before,
        valid_from: v.from, valid_to: v.to, case_manager_name: blank(v.cm_name), case_manager_email: blank(v.cm_email), case_manager_phone: blank(v.cm_phone), notes: blank(v.notes),
      };
      if (await attempt(() => save.mutateAsync({ id: auth?.id, values: auth ? (({ sessions_used_before: _b, ...rest }) => rest)(values) as typeof values : values }))) onDone();
    }}>
      <Field id="au-funder" label="Funder"><FunderPicker id="au-funder" value={v.funder_id} onChange={(id) => setV((x) => ({ ...x, funder_id: id }))} /></Field>
      <div className="row-2">
        <Field id="au-disc" label="Discipline">
          <select id="au-disc" className="input" value={v.discipline} onChange={set('discipline')}>
            <option value="">Choose…</option>
            {DISCIPLINES.filter((d) => d.value !== 'other').map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
          </select>
        </Field>
        <Field id="au-ref" label="Authorisation no." optional><input id="au-ref" className="input" autoComplete="off" autoCapitalize="characters" value={v.reference} onChange={set('reference')} /></Field>
      </div>
      <div className="row-2">
        <Field id="au-n" label="Sessions authorised"><input id="au-n" className="input" inputMode="numeric" value={v.sessions} onChange={(e) => setV((x) => ({ ...x, sessions: e.target.value.replace(/\D/g, '') }))} /></Field>
        {!auth ? (
          <Field id="au-before" label="Already used" hint="Before this app, if any"><input id="au-before" className="input" inputMode="numeric" value={v.before} onChange={(e) => setV((x) => ({ ...x, before: e.target.value.replace(/\D/g, '') }))} /></Field>
        ) : <span />}
      </div>
      <div className="row-2">
        <Field id="au-from" label="Valid from"><input id="au-from" className="input" type="date" value={v.from} onChange={set('from')} /></Field>
        <Field id="au-to" label="Valid to"><input id="au-to" className="input" type="date" value={v.to} onChange={set('to')} /></Field>
      </div>
      <fieldset className="score-group">
        <legend>Case manager for this authorisation</legend>
        <Field id="au-cm" label="Name" optional><input id="au-cm" className="input" autoComplete="off" value={v.cm_name} onChange={set('cm_name')} /></Field>
        <div className="row-2">
          <Field id="au-cm-email" label="Email" optional><input id="au-cm-email" className="input" type="email" inputMode="email" autoCapitalize="none" value={v.cm_email} onChange={set('cm_email')} /></Field>
          <Field id="au-cm-phone" label="Phone" optional><input id="au-cm-phone" className="input" type="tel" inputMode="tel" value={v.cm_phone} onChange={set('cm_phone')} /></Field>
        </div>
      </fieldset>
      <Field id="au-notes" label="Notes" optional><textarea id="au-notes" className="input" rows={2} value={v.notes} onChange={set('notes')} /></Field>
      <p className="muted small">Sessions used are counted from visits by a clinician of this discipline between these dates.</p>
      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
      {save.isError ? <p className="alert alert-error" role="alert">Couldn't save. {friendlyError(save.error)}</p> : null}
      <button type="submit" className="btn btn-primary btn-block" disabled={!online || save.isPending}>{auth ? 'Save changes' : 'Add authorisation'}</button>
    </form>
  );
}

export function AuthCard({ a, onEdit }: { a: AuthorisationUsage; onEdit?: () => void }) {
  const online = useOnline();
  const cancel = useCancelAuthorisation();
  const st = AUTH_STATUS[a.status];
  return (
    <article className={`card auth-card auth-${a.status}`}>
      <div className="plan-head">
        <strong>{authTitle(a)}</strong>
        <span className={`pill pill-${st.tone}`}>{st.label}</span>
      </div>
      {a.status === 'cancelled' ? <p className="muted small">Cancelled: {a.cancel_reason}</p> : (
        <>
          <span className="progress-bar" role="progressbar" aria-label="Sessions used" aria-valuemin={0} aria-valuemax={a.sessions_authorised} aria-valuenow={a.sessions_used}>
            <span style={{ width: `${Math.round(usageFraction(a) * 100)}%` }} />
          </span>
          <p className="small">{usageText(a)}</p>
        </>
      )}
      {a.case_manager_name || a.case_manager_email ? <p className="muted small">Case manager: {[a.case_manager_name, a.case_manager_email, a.case_manager_phone].filter(Boolean).join(' · ')}</p> : null}
      {a.notes ? <p className="muted small pre">{a.notes}</p> : null}
      {onEdit && a.status !== 'cancelled' ? (
        <div className="note-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onEdit}>Edit</button>
          <button type="button" className="btn btn-link btn-danger-text" disabled={!online || cancel.isPending}
            onClick={() => { const reason = window.prompt('Why cancel this authorisation? (e.g. captured twice, funder withdrew it)'); if (reason && reason.trim()) void attempt(() => cancel.mutateAsync({ id: a.id, reason: reason.trim() })); }}>Cancel</button>
        </div>
      ) : null}
      {cancel.isError ? <p className="alert alert-error small" role="alert">{friendlyError(cancel.error)}</p> : null}
    </article>
  );
}

/** On the patient page: what funders authorised, and how much is used. Any staff member. */
export function FundingSection({ patientId }: { patientId: string }) {
  const q = useAuthorisations(patientId);
  const [sheet, setSheet] = useState<null | { auth?: AuthorisationUsage }>(null);
  const [showOld, setShowOld] = useState(false);
  const all = q.data ?? [];
  const current = all.filter((a) => !['expired', 'cancelled'].includes(a.status));
  const old = all.filter((a) => ['expired', 'cancelled'].includes(a.status));
  return (
    <section className="section">
      <div className="section-head">
        <h2>Funding and authorisations</h2>
        <button type="button" className="btn btn-link" onClick={() => setSheet({})}>+ Authorisation</button>
      </div>
      {q.isError ? <p className="alert alert-error">{friendlyError(q.error)}</p> : null}
      {q.data && all.length === 0 ? <p className="muted small">No authorisations recorded. Add one when a medical aid or case manager authorises sessions.</p> : null}
      <div className="plans">{current.map((a) => <AuthCard key={a.id} a={a} onEdit={() => setSheet({ auth: a })} />)}</div>
      {old.length ? (
        <>
          <button type="button" className="btn btn-link" onClick={() => setShowOld((x) => !x)}>{showOld ? 'Hide' : 'Show'} expired and cancelled ({old.length})</button>
          {showOld ? <div className="plans">{old.map((a) => <AuthCard key={a.id} a={a} />)}</div> : null}
        </>
      ) : null}
      <Sheet open={!!sheet} onClose={() => setSheet(null)} title={sheet?.auth ? 'Edit authorisation' : 'New authorisation'}>
        {sheet ? <AuthorisationForm key={sheet.auth?.id ?? 'new'} patientId={patientId} auth={sheet.auth} onDone={() => setSheet(null)} /> : null}
      </Sheet>
    </section>
  );
}

/** Today: authorisations running low, used up or about to expire, so someone asks the funder in time. */
export function AuthorisationsToWatch() {
  const q = useAuthorisations(null);
  const list = needsAttention(q.data ?? []);
  if (list.length === 0) return null;
  return (
    <section className="section">
      <h2>Authorisations to watch ({list.length})</h2>
      <ul className="list card">
        {list.slice(0, 8).map((a) => (
          <li key={a.id}>
            <Link to={`/patients/${a.patient_id}`} className="list-row">
              <span className="list-main">
                <strong>{a.patient_name} · {authTitle(a)}</strong>
                <span className="muted small">{a.status === 'expiring' ? `Ends ${formatDate(a.valid_to)} · ` : ''}{usageText(a)}</span>
              </span>
              <span className={`pill pill-${AUTH_STATUS[a.status].tone}`}>{AUTH_STATUS[a.status].label}</span>
            </Link>
          </li>
        ))}
      </ul>
      {list.length > 8 ? <p className="muted small">And {list.length - 8} more.</p> : null}
    </section>
  );
}
